import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { Host } from './Host.js';
import { spawn } from 'node:child_process';
import { setTimeout as setTimeoutPromise } from 'node:timers/promises';
import { logger } from './logger.js';
import { Exit } from './Exit.js';
import type { IRegisteredAsyncTask } from './Exit.js';

// A child may trap SIGTERM for a graceful shutdown (ADR-0010); if that stalls, `closed` never
// resolves. Escalate to SIGKILL (which can't be trapped) after this grace. Keep below Exit's
// SHUTDOWN_GRACE_MS (checked by shutdownGrace.spec.ts) so this runs before the shutdown backstop.
export const SIGKILL_GRACE_MS = 5000;

export type SpawnOptionsExtended = SpawnOptions & {
  onMessage?: (data: unknown) => void;
  forceRender?: true;
};

export interface IProcess {
  readonly pid: number;
  readonly stdout: string;
  readonly stderr: string;
  /** code remains undefined until the process is closed */
  readonly code: number | undefined;
  readonly closed: Promise<void>;
  kill(): Promise<void>;
}

class ProcessStopper {
  private _process: Process | undefined;

  set process(value: Process) {
    this._process = value;
  }

  async stop() {
    await this._process?.kill();
    return this._process?.closed;
  }
}

export const splitLines = (string: string): string[] =>
  string.split(/\r?\n/).filter((line, index, array) => index < array.length - 1 || line.length > 0);

function sanitizeSpawnOptions(options: SpawnOptions): object {
  if (!options.env) return options;
  const { env, ...rest } = options;
  return { ...rest, env: Object.keys(env) };
}

export class Process implements IProcess {
  static readonly sendToParent: (message: unknown) => void = (message) => {
    if (process.send === undefined) {
      throw new Error('process.send is not defined: this process has not been created with IPC mappings');
    }
    process.send(message);
  };

  static readonly spawn: (command: string, arguments_: string[], options?: SpawnOptionsExtended) => IProcess = (
    command,
    arguments_,
    options = {}
  ) => {
    const { onMessage, forceRender: _forceRender, ...spawnOptions } = options;
    const finalCommand = command === 'node' ? Host.nodePath : command;
    let asyncTask: IRegisteredAsyncTask | undefined;
    try {
      const stopper = new ProcessStopper();
      asyncTask = Exit.registerAsyncTask({
        name: `Process.spawn(${command},${arguments_.join(',')})`,
        stop: () => stopper.stop()
      });
      if (onMessage) {
        const stdio = spawnOptions.stdio;
        spawnOptions.stdio = Array.isArray(stdio)
          ? [...stdio, 'ipc']
          : [stdio ?? 'pipe', stdio ?? 'pipe', stdio ?? 'pipe', 'ipc'];
      }
      const childProcess = spawn(finalCommand, arguments_, spawnOptions);
      const logMethod = childProcess.pid ? 'debug' : 'warn';
      logger[logMethod]({
        source: 'process',
        processId: childProcess.pid,
        message: 'spawned',
        data: { command, arguments: arguments_, options: sanitizeSpawnOptions(spawnOptions) }
      });
      const process = new Process(childProcess, asyncTask, options);
      stopper.process = process;
      return process;
    } catch (error) {
      logger.error({
        source: 'process',
        message: 'spawn failed',
        data: {
          command,
          arguments: arguments_,
          options: sanitizeSpawnOptions(spawnOptions)
        },
        error
      });
      asyncTask?.[Symbol.dispose]();
      throw error;
    }
  };

  private _stdout: string[] = [];
  get stdout() {
    return this._stdout.join('');
  }

  private _stderr: string[] = [];
  get stderr() {
    return this._stderr.join('');
  }

  private _code: number | undefined;
  get code() {
    return this._code;
  }

  private _closed: Promise<void>;
  get closed() {
    return this._closed;
  }

  private _childProcess: ChildProcess;
  private _asyncTask: IRegisteredAsyncTask;
  private _forceKillTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(childProcess: ChildProcess, asyncTask: IRegisteredAsyncTask, options: SpawnOptionsExtended) {
    this._childProcess = childProcess;
    this._asyncTask = asyncTask;
    const { promise, resolve } = Promise.withResolvers<void>();
    this._closed = promise;
    if (options.onMessage) {
      this._childProcess.on('message', options.onMessage);
    }
    const { forceRender } = options;
    this._childProcess.stdout?.on('data', (buffer: Buffer) => {
      const message = buffer.toString();
      for (const line of splitLines(message)) {
        logger.info({ source: 'process/stdout', processId: this.pid, forceRender, message: line });
      }
      this._stdout.push(message);
    });
    this._childProcess.stderr?.on('data', (buffer: Buffer) => {
      const message = buffer.toString();
      for (const line of splitLines(message)) {
        logger.error({ source: 'process/stderr', processId: this.pid, forceRender, message: line });
      }
      this._stderr.push(message);
    });
    this._childProcess
      .on('error', (error) => {
        logger.error({
          source: 'process',
          processId: childProcess.pid,
          message: error.message,
          error
        });
      })
      .on('close', (code) => {
        this._code = code ?? 0;
        clearTimeout(this._forceKillTimer);
        const logLevel = this._code === 0 ? 'debug' : 'warn';
        logger[logLevel]({
          source: 'process',
          processId: this.pid,
          message: 'closed',
          data: { code: this._code }
        });
        this._asyncTask[Symbol.dispose]();
        setTimeout(resolve, 0); // Or it will appear as a leak
      });
  }

  get pid(): number {
    return this._childProcess.pid!;
  }

  async kill(): Promise<void> {
    logger.debug({
      source: 'process',
      processId: this.pid,
      message: 'kill'
    });
    try {
      if (Host.platform() === 'win32') {
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- secure
        const killProcess = spawn('taskkill', ['/F', '/T', '/PID', this.pid.toString()], {
          windowsHide: true
        });
        // No asynctask required, supposed to be fast
        const { promise, resolve } = Promise.withResolvers<void>();
        killProcess.on('close', () => setTimeout(resolve, 0)); // Or it will appear as a leak
        await promise;
      } else {
        try {
          // Requires the child to be a process-group leader (spawned with detached:true),
          // so the whole subtree is reaped. See Npm.ts / start.ts / coverage spawns.
          process.kill(-this.pid);
        } catch {
          // Group kill failed: either the child was NOT detached (subtree may be orphaned)
          // or the group is already gone (normal race). Fall back to killing the pid only.
          logger.warn({
            source: 'process',
            processId: this.pid,
            message:
              'group kill failed; killing pid only — if this process spawned children, they may be orphaned (was it spawned with detached:true?)'
          });
          try {
            process.kill(this.pid);
          } catch {
            // already dead
          }
        }
        if (this._code === undefined) {
          this._scheduleForceKill();
        }
      }
      logger.debug({
        source: 'process',
        processId: this.pid,
        message: 'killed'
      });
    } catch (error) {
      logger.debug({
        source: 'process',
        processId: this.pid,
        message: 'unable to kill',
        error
      });
    }
  }

  private _scheduleForceKill(): void {
    this._forceKillTimer = setTimeout(() => {
      if (this._code !== undefined) {
        return; // already exited; never signal a possibly-reused pid
      }
      logger.warn({
        source: 'process',
        processId: this.pid,
        message: `process did not exit ${SIGKILL_GRACE_MS}ms after SIGTERM; sending SIGKILL`
      });
      try {
        process.kill(-this.pid, 'SIGKILL');
      } catch {
        try {
          process.kill(this.pid, 'SIGKILL');
        } catch {
          // already dead
        }
      }
    }, SIGKILL_GRACE_MS);
  }

  static readonly sleep = (ms: number): Promise<void> => setTimeoutPromise(ms);
}
