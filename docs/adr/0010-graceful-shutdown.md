# ADR-0010: Graceful Shutdown

## Status
Accepted

## Context

`ui5-test-runner` coordinates multiple long-lived resources — an HTTP server (Worker thread), one or more browser windows, spawned child processes (`start` command, batch children), and two logger worker threads. When the process is interrupted by a signal or encounters a fatal error, all of these resources must be released in the right order and without races. Child processes are spawned detached (own process group) so they can be group-killed; this makes orderly shutdown the *only* thing that stops them — a process that dies without running `shutdown()` orphans its servers (observed as `EADDRINUSE` on the next run).

Several constraints shaped the design:

1. **Order matters**: the HTTP server must stay alive while browser pages are still loading resources from it; pages must close before the browser is released; logger must stop last so shutdown events themselves are captured.
2. **Resources are created at different times**: a page task registered three seconds into a run must participate in shutdown just like a resource registered at startup.
3. **Shutdown can be triggered from multiple places**: a termination signal (SIGINT/SIGTERM/SIGHUP), an unhandled rejection in `cli.ts`, or a fatal assertion — all must converge on the same cleanup path without double-free races.
4. **Post-shutdown registrations must fail fast**: if a new page task tries to register after shutdown has started, silently succeeding would leave a dangling resource. It must throw immediately so the caller's error handler can deal with it.
5. **`using` / `Symbol.dispose`**: TypeScript 5.2+ TC39 explicit resource management allows scoped cleanup without manual `try/finally`. The registry must produce disposable handles.

## Decision

A single static class `Exit` (`src/platform/Exit.ts`) owns the task registry and the termination-signal handlers. It is the only path to orderly shutdown.

### Task registry — LIFO order

```
Exit.registerAsyncTask({ name: string, stop: () => void | Promise<void> })
  → IRegisteredAsyncTask  (implements Symbol.dispose)
```

Every resource that needs cleanup calls `registerAsyncTask` when it is created. Registration returns a handle whose `[Symbol.dispose]()` removes the task from the list — used with `using` for automatic unregistration when a scope exits normally.

`shutdown()` drains `_asyncTasks` from the end (LIFO):

```
  SIGINT/SIGTERM/SIGHUP / fatal error
        │
        ▼
  Exit.shutdown()
        │
        ▼  tasks stopped in reverse registration order
  ┌───────────────────────────────────────────────────┐
  │  Exit._asyncTasks                                 │
  │                                                   │
  │  [0] HTTP server (registered first, stopped last) │
  │  [1] pageTask /foo.html                           │
  │  [2] pageTask /bar.html   ◄── stopped first       │
  │  [3] Process.spawn(start)                         │
  └───────────────────────────────────────────────────┘
        │
        ▼  (after all tasks stop)
  Exit._checkForHandlesLeak()
        │
        ▼
  logger.stop()
```

LIFO naturally encodes the dependency: resources registered later are typically innermost and should be torn down before outer resources they depend on.

### Post-shutdown registration throws `ExitShutdownError`

```typescript
static registerAsyncTask(task: IAsyncTask): IRegisteredAsyncTask {
  if (this._enteringShutdown) {
    throw new ExitShutdownError();
  }
  // …
}
```

`ExitShutdownError` is a named subclass of `Error`. Callers that cannot handle it (e.g. a new page task starting just as shutdown begins) propagate it up; `parallelize()` catches it via its stop mechanism. `logger.error` automatically downgrades records whose `error` is an `ExitShutdownError` to `debug` level, preventing spurious error noise in the terminal during a clean CTRL+C.

### Termination-signal handlers

```typescript
/* v8 ignore else -- @preserve */
if (Thread.isMainThread) {
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, Exit.handleSignal.bind(Exit, signal));
  }
}
```

Every *catchable* termination signal converges on `shutdown()`, so spawned child processes are stopped rather than orphaned:

- **SIGINT** — Ctrl-C from an interactive terminal
- **SIGTERM** — `kill <pid>`, CI job cancellation, `docker stop`, `timeout`
- **SIGHUP** — controlling terminal / SSH session closes

`requestShutdown()` sets `_logLevel` to `'info'` (so shutdown progress is visible on the terminal, not just in traces) then calls `shutdown()`. `handleSignal(signal)` logs which signal was received and delegates to `requestShutdown()`; it is the handler registered for the OS signals. `requestShutdown()` is also called directly by the logger's raw-mode Ctrl-C detection (`logger.ts`), where the terminal consumes the keypress itself and there is no OS signal to name. Handlers are registered only on the main thread — worker threads do not call `Exit.shutdown()`.

**SIGKILL cannot be trapped** (nor can an OOM kill); those paths still orphan detached children. The only guard there is avoiding fixed ports or sweeping them before a run.

### Shutdown deadline (backstop)

Trapping SIGTERM turned "die immediately" into "run `shutdown()`", which can stall — a `stop()` has no per-task timeout, so a child that traps SIGTERM and stalls its own shutdown, or any other stuck task, blocks `shutdown()` forever. Two cooperating bounds restore guaranteed termination:

- **Child reaping** — `Process.kill` (`SIGKILL_GRACE_MS`, 5s): a spawned child that ignores SIGTERM is escalated to SIGKILL, which cannot be trapped, so its `closed` eventually resolves.
- **Whole-shutdown backstop** — `Exit.requestShutdown` (`SHUTDOWN_GRACE_MS`, 10s): an externally requested shutdown (signal, Ctrl-C) arms an `unref`'d timer that force-exits the process if the graceful shutdown overruns. This covers stalls that are not killable children (a hung server close, `logger.stop()`, a non-process task), and signals sent to the top-level process directly (CI cancellation, `docker stop`) where no parent is running the child escalation.

The backstop is a cap, not a guarantee that every task stops first: because tasks are drained sequentially to preserve LIFO order, several simultaneously-stuck tasks can exceed the cap and be force-exited, leaving stragglers for the OS/container to reap. `SHUTDOWN_GRACE_MS` must stay greater than `SIGKILL_GRACE_MS` so the common single-stuck-child case reaps cleanly; the ordering is enforced by `src/platform/shutdownGrace.spec.ts`.

**Parallelising the drain to bound the total time was considered and rejected.** It would tear resources down out of order and reintroduce the teardown races this ADR exists to prevent — a page still fetching from a server killed concurrently, a browser released while its pages are open — and would require the explicit dependency graph LIFO was chosen to avoid.

### Handle leak detection

After all tasks have stopped, `_checkForHandlesLeak()` inspects `process._getActiveHandles()` and logs any unexpected handles. Known-safe handles (stdio streams, one `MessagePort` for the logger `BroadcastChannel`, `TLSSocket`/`Socket` which are destroyed immediately) are demoted to `debug`. Anything else is logged at `warn` so it is visible after a run.

### `Exit.code`

`process.exitCode` is accessed only via `Exit.code` (getter/setter). The setter asserts `Thread.isMainThread` — worker threads must never write `exitCode`. The end command uses this setter to reconcile the final exit code with its own (fail-only by default; full override via `--end-override-exit-code`, see [ADR-0007](./0007-start-end-command-lifecycle.md)).

## Consequences

### Positive
- ✅ **Single shutdown path**: termination signals (SIGINT/SIGTERM/SIGHUP), unhandled rejection, and explicit `shutdown()` calls all converge on the same code — no parallel teardown races
- ✅ **Order guaranteed by construction**: LIFO registration eliminates the need for an explicit dependency graph
- ✅ **`using`-compatible**: `IRegisteredAsyncTask` implements `Symbol.dispose`, so scoped resources unregister themselves automatically without a `try/finally`
- ✅ **Post-shutdown safety**: `ExitShutdownError` surfaces races at the point of registration rather than silently leaking resources
- ✅ **Leak visibility**: `_checkForHandlesLeak()` catches handles that would keep the process alive after shutdown without any explicit process.exit() call
- ✅ **Guaranteed termination**: a stalled graceful shutdown is force-exited after `SHUTDOWN_GRACE_MS`, and a child that ignores SIGTERM is SIGKILLed after `SIGKILL_GRACE_MS` (see "Shutdown deadline")

### Negative/Trade-offs
- ❌ **Static class**: `Exit` is a static singleton; it cannot be reset between test runs without explicit cleanup, so unit tests that exercise shutdown must restore state manually
- ❌ **`process._getActiveHandles` is undocumented**: the leak detector degrades gracefully when it is absent, but it relies on a Node.js internal
- ❌ **No per-task timeout**: an individual `stop()` still has no deadline; a stuck task is bounded only by the whole-shutdown backstop (and, for children, SIGKILL escalation), not reaped individually. Several stuck at once can be force-exited mid-drain, leaving stragglers for the OS/container

### Mitigation
- Tests that exercise `Exit` reset `_asyncTasks` and `_enteringShutdown` in `afterEach`
- `_checkForHandlesLeak` logs a `warn` and returns (rather than throwing) when `_getActiveHandles` is absent
- A stalled shutdown no longer hangs indefinitely: `SHUTDOWN_GRACE_MS` force-exits the process and `SIGKILL_GRACE_MS` force-kills stuck children (see "Shutdown deadline")

## Related Files & Modules

- **`src/platform/Exit.ts`** — `Exit` class, `ExitShutdownError`, `IAsyncTask`, `IRegisteredAsyncTask`
- **`src/platform/Process.ts`** — `Process.spawn()` auto-registers the child process with `Exit`; `Process.kill()` escalates to SIGKILL after `SIGKILL_GRACE_MS`
- **`src/platform/shutdownGrace.spec.ts`** — asserts `SHUTDOWN_GRACE_MS > SIGKILL_GRACE_MS`
- **`src/modes/test/server.ts`** — HTTP server registers its shutdown task with `Exit` synchronously when `Server.start()` is called (before the worker's `ready` message resolves the port)
- **`src/modes/test/pageTask.ts`** — each page task registers with `Exit`; catches `ExitShutdownError` via `parallelize`
- **`src/modes/mcp/index.ts`** — MCP server registers with `Exit`
- **`src/platform/logger.ts`** — `logger.stop()` is called last, after all tasks are drained; also downgrades records whose `error` is an `ExitShutdownError` to `debug`
- **`src/end.ts`** — writes `Exit.code` after the end command closes (see [ADR-0007](./0007-start-end-command-lifecycle.md))
