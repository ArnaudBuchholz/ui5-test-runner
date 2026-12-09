import { ServerResponse, ClientRequest } from 'node:http';
import { Thread } from './Thread.js';
import { assert } from './assert.js';
import { logger } from './logger/proxy.js';

export interface IAsyncTask {
  name: string;
  stop: () => void | Promise<void>;
}

export interface IRegisteredAsyncTask {
  /** Unregister the task, can be used with using */
  [Symbol.dispose](): void;
}

interface InternalAsyncTask extends IAsyncTask {
  id: number;
}

export class ExitShutdownError extends Error {
  constructor() {
    super('Exiting application');
    this.name = 'ExitShutdownError';
  }
}

export const SHUTDOWN_GRACE_MS = 10_000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any, sonarjs/redundant-type-aliases -- No official documentation on handle type
type Handle = any;

const socketHandleDescriptor = (handle: Handle) => {
  if (handle._httpMessage instanceof ServerResponse) {
    const { method, url } = handle._httpMessage.req;
    return `IncomingRequest ${method} ${url}`;
  }
  if (handle._httpMessage instanceof ClientRequest) {
    const { path, method, host, protocol } = handle._httpMessage;
    return `ClientRequest ${method} ${protocol}//${host}${path}`;
  }
  if (handle.localAddress) {
    const { localAddress, localPort, remoteAddress, remotePort } = handle;
    return remoteAddress === undefined
      ? `local ${localAddress}:${localPort}`
      : `local ${localAddress}:${localPort} <-> remote ${remoteAddress}:${remotePort}`;
  }
  if (handle._handle) {
    const underlyingHandle = handle._handle;
    const underlyingClassName: string =
      underlyingHandle && underlyingHandle.constructor && underlyingHandle.constructor.name;
    return underlyingClassName || 'handle unknown';
  }
  return 'unknown';
};

const handleDescriptors: { [key in string]: (handle: Handle) => string } = {
  ChildProcess: (handle: Handle) => {
    return (
      `pid: ${handle.pid}` +
      (handle.spawnargs ? ` ${handle.spawnargs.map((value: string) => value.replaceAll(' ', '␣'))}` : ' unknown')
    );
  },
  ReadStream: (handle: Handle) => (handle.fd === 0 ? `stdin isTTY: ${handle.isTTY}` : `fd: ${handle.fd}`),
  Server: (handle: Handle) => `connections: ${handle._connections} events: ${handle._eventsCount}`,
  Socket: socketHandleDescriptor,
  TLSSocket: socketHandleDescriptor,
  WriteStream: (handle: Handle) =>
    handle.fd < 3
      ? `${[0, 'stdout', 'stderr'][handle.fd]} ${handle.columns}x${handle.rows} isTTY: ${handle.isTTY}`
      : `fd: ${handle.fd}`
};

const isStdStream = (handle: Handle) => 'fd' in handle && handle.fd >= 0 && handle.fd < 3;

const unknownHandleDescriptor = (_handle: Handle) => 'unknown';

const describeHandle = (handle: Handle) => {
  const className = (handle && handle.constructor && handle.constructor.name) as string | undefined;
  return className
    ? { className, label: (handleDescriptors[className] ?? unknownHandleDescriptor)(handle) }
    : { className: 'unknown', label: unknownHandleDescriptor(handle) };
};

export class Exit {
  private static _asyncTaskId = 0;
  private static _asyncTasks: InternalAsyncTask[] = [];

  private static _checkForHandlesLeak() {
    const undocumentedProcess = process as { _getActiveHandles?: () => Handle[] };
    if (!undocumentedProcess._getActiveHandles) {
      logger?.warn({ source: 'exit/handle', message: 'missing process._getActiveHandles' });
      return;
    }
    const activeHandles: Handle[] = undocumentedProcess._getActiveHandles();
    let isMessagePortFound = false;
    for (const handle of activeHandles) {
      const { className, label } = describeHandle(handle);
      if (isStdStream(handle)) {
        logger?.debug({ source: 'exit/handle', message: `${className} ${label}` });
      } else if (className === 'MessagePort' && !isMessagePortFound) {
        // One MessagePort is expected to remain because of the BroadcastChannel
        isMessagePortFound = true;
        logger?.debug({ source: 'exit/handle', message: `${className} ${label}` });
      } else if (['TLSSocket', 'Socket'].includes(className)) {
        // These are common and handled through destroy
        logger?.debug({ source: 'exit/handle', message: `destroying leak ${className} ${label}` });
        handle.destroy();
      } else {
        logger?.warn({ source: 'exit/handle', message: `possible leak ${className} ${label}` });
      }
    }
  }

  static get code() {
    return (process.exitCode ?? 0) as number;
  }

  static set code(code: number) {
    assert(Thread.isMainThread, 'Exit.code can be set only on main thread');
    process.exitCode = code;
  }

  static registerAsyncTask(task: IAsyncTask): IRegisteredAsyncTask {
    assert(Thread.isMainThread, 'Exit.registerAsyncTask can be called only on main thread');
    if (this._enteringShutdown) {
      throw new ExitShutdownError();
    }
    const id = ++this._asyncTaskId;
    this._asyncTasks.push({
      id,
      ...task
    });
    return {
      [Symbol.dispose]() {
        const index = Exit._asyncTasks.findIndex((task) => task.id === id);
        try {
          assert(
            Exit._enteringShutdown || index !== -1,
            `unable to find Exit async task "${task.name}" to unregister (shutdown=${Exit._enteringShutdown})`
          );
          Exit._asyncTasks.splice(index, 1);
        } catch {
          // ignore
        }
      }
    };
  }

  private static _enteringShutdown = false;
  private static _logLevel: 'debug' | 'info' = 'debug';
  private static _forceExitTimer: ReturnType<typeof setTimeout> | undefined;

  static async shutdown() {
    assert(Thread.isMainThread, 'Exit.shutdown can be called only on main thread');
    if (this._enteringShutdown) {
      return;
    }
    this._enteringShutdown = true;
    const logLevel = this._logLevel;
    while (this._asyncTasks.length > 0) {
      const task = this._asyncTasks.at(-1)!; // length > 0
      try {
        logger?.[logLevel]({ source: 'exit', message: `Stopping ${task.name}...` });
        await task.stop();
        logger?.[logLevel]({ source: 'exit', message: `${task.name} stopped.` });
      } catch (error) {
        logger?.[logLevel]({ source: 'exit', message: `Failed while stopping ${task.name}...`, error });
      } finally {
        if (task === this._asyncTasks.at(-1)) {
          this._asyncTasks.pop();
        }
      }
    }
    this._checkForHandlesLeak();
    logger?.[logLevel]({ source: 'exit', message: `Stopping logger...` });
    await logger?.stop();
    this._disarmForceExit();
  }

  static requestShutdown(this: typeof Exit) {
    this._logLevel = 'info';
    this._armForceExit();
    void this.shutdown();
  }

  private static _armForceExit() {
    if (this._forceExitTimer) {
      return;
    }
    this._forceExitTimer = setTimeout(() => {
      logger?.warn({
        source: 'exit',
        message: `graceful shutdown did not complete within ${SHUTDOWN_GRACE_MS}ms; forcing exit`
      });
      // a stalled task keeps the loop alive, so only a hard exit terminates it (exitCode would never drain)
      // eslint-disable-next-line unicorn/no-process-exit -- forced termination after stalled shutdown
      process.exit(this.code);
    }, SHUTDOWN_GRACE_MS);
    this._forceExitTimer.unref();
  }

  private static _disarmForceExit() {
    clearTimeout(this._forceExitTimer);
    this._forceExitTimer = undefined;
  }

  static handleSignal(this: typeof Exit, signal: NodeJS.Signals) {
    logger?.info({ source: 'exit', message: `received ${signal}, shutting down...` });
    this.requestShutdown();
  }
}

/* v8 ignore else -- @preserve */
if (Thread.isMainThread) {
  // Trap every catchable termination signal so spawned child processes (start command, batch
  // children, servers) are stopped through Exit.shutdown() instead of being orphaned:
  //   SIGINT  — Ctrl-C from an interactive terminal
  //   SIGTERM — `kill <pid>`, CI job cancellation, `docker stop`, `timeout`
  //   SIGHUP  — controlling terminal / SSH session closes
  // SIGKILL (and OOM) cannot be trapped; those paths can still orphan children.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, Exit.handleSignal.bind(Exit, signal));
  }
}
