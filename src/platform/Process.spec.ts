import { it, expect, vi, beforeEach, afterEach, describe } from 'vitest';
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import type { Process as ProcessType } from './Process.js';
import { Exit, ExitShutdownError } from './Exit.js';
import { __lastRegisteredExitAsyncTask, __unregisterExitAsyncTask } from './mock.js';
import { Host } from './Host.js';
import { logger } from './logger.js';
const { splitLines, Process } = await vi.importActual<{
  splitLines: (string: string) => string[];
  Process: typeof ProcessType;
}>('./Process.js');

const createMockChildProcess = () => {
  type EventHandler = (...arguments_: unknown[]) => unknown;
  const processHandlers = new Map<string, EventHandler[]>();
  const stdoutHandlers = new Map<string, EventHandler[]>();
  const stderrHandlers = new Map<string, EventHandler[]>();

  const registerHandler = (map: Map<string, EventHandler[]>, event: string, handler: EventHandler) => {
    if (!map.has(event)) {
      map.set(event, []);
    }
    map.get(event)!.push(handler);
  };

  return {
    pid: 1000 + (Date.now() % 1000),
    stdout: {
      on: vi.fn((event: string, handler: EventHandler) => {
        registerHandler(stdoutHandlers, event, handler);
      })
    },
    stderr: {
      on: vi.fn((event: string, handler: EventHandler) => {
        registerHandler(stderrHandlers, event, handler);
      })
    },
    on: vi.fn(function (this: ReturnType<typeof createMockChildProcess>, event: string, handler: EventHandler) {
      registerHandler(processHandlers, event, handler);
      return this;
    }),
    // Helper methods to trigger events in tests
    emit: (event: string, ...arguments_: unknown[]) => {
      const allHandlers = processHandlers.get(event) ?? [];
      for (const handler of allHandlers) {
        handler(...arguments_);
      }
    },
    emitStdout: (event: string, ...arguments_: unknown[]) => {
      const allHandlers = stdoutHandlers.get(event) ?? [];
      for (const handler of allHandlers) {
        handler(...arguments_);
      }
    },
    emitStderr: (event: string, ...arguments_: unknown[]) => {
      const allHandlers = stderrHandlers.get(event) ?? [];
      for (const handler of allHandlers) {
        handler(...arguments_);
      }
    }
  };
};

let mockChildProcess: ReturnType<typeof createMockChildProcess> | undefined;

vi.mock(import('node:child_process'), () => ({
  spawn: vi.fn().mockImplementation(() => mockChildProcess)
}));
vi.spyOn(Process.prototype, 'kill');
vi.spyOn(process, 'kill').mockImplementation(() => true);

beforeEach(() => {
  vi.clearAllMocks();
  mockChildProcess = createMockChildProcess();
});

describe('splitLines', () => {
  it.each([
    ['abc', ['abc']],
    ['abc\n', ['abc']],
    ['abc\r\n', ['abc']],
    ['abc\ndef\n', ['abc', 'def']],
    ['abc\r\ndef\r\n', ['abc', 'def']],
    ['abc\ndef', ['abc', 'def']]
  ])(`splits %s into %j`, (string, expected) => {
    expect(splitLines(string)).toStrictEqual(expected);
  });
});

describe('sendToParent', () => {
  it('triggers process.send', () => {
    process.send = vi.fn();
    const message = {};
    Process.sendToParent(message);
    expect(process.send).toHaveBeenCalledWith(message);
  });

  it('fails with a clear error message', () => {
    process.send = undefined;
    const message = {};
    expect(() => Process.sendToParent(message)).toThrow(
      'process.send is not defined: this process has not been created with IPC mappings'
    );
  });
});

describe('spawn', () => {
  it('passes options object as-is when options.env is falsy', () => {
    const options = { detached: true };
    Process.spawn('node', [], options);
    expect(logger.debug).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ options: { detached: true } }) as unknown
      })
    );
  });

  it('includes forceRender in stdout log entries when forceRender is true', () => {
    const childProcess = Process.spawn('node', [], { forceRender: true });
    mockChildProcess?.emitStdout('data', 'line');
    expect(logger.info).toHaveBeenCalledWith({
      source: 'process/stdout',
      processId: childProcess.pid,
      forceRender: true,
      message: 'line'
    });
  });

  it('includes forceRender in stderr log entries when forceRender is true', () => {
    const childProcess = Process.spawn('node', [], { forceRender: true });
    mockChildProcess?.emitStderr('data', 'err');
    expect(logger.error).toHaveBeenCalledWith({
      source: 'process/stderr',
      processId: childProcess.pid,
      forceRender: true,
      message: 'err'
    });
  });

  it('allocates a Process instance after calling node.js spawn', () => {
    const options = {};
    const childProcess = Process.spawn('whatever', ['a', 'b'], options);
    expect(spawn).toHaveBeenCalledWith('whatever', ['a', 'b'], options);
    expect(childProcess).toBeInstanceOf(Process);
  });

  it('substitutes node command', () => {
    Process.spawn('node', []);
    expect(spawn).toHaveBeenCalledWith(process.argv[0], [], {});
  });

  it('documents spawning', () => {
    const childProcess = Process.spawn('node', []);
    expect(logger.debug).toHaveBeenCalledWith({
      source: 'process',
      processId: childProcess.pid,
      message: 'spawned',
      data: { command: 'node', arguments: [], options: {} }
    });
  });

  it('logs env keys (not values) when options.env is provided', () => {
    Process.spawn('node', [], { env: { SECRET: 'password', PATH: '/usr/bin' } });
    const debugCall = vi
      .mocked(logger.debug)
      .mock.calls.find(([attributes]) => (attributes as { message: string }).message === 'spawned');
    expect(debugCall).toBeDefined();
    const loggedOptions = (debugCall![0] as { data: { options: { env: string[] } } }).data.options;
    expect(loggedOptions.env).toContain('SECRET');
    expect(loggedOptions.env).toContain('PATH');
    expect(loggedOptions.env).not.toContain('password');
  });

  it('uses warn instead of debug to log spawned when pid is falsy', () => {
    const noOpChildProcess = createMockChildProcess();
    Object.defineProperty(noOpChildProcess, 'pid', { value: 0 });
    vi.mocked(spawn).mockImplementationOnce(() => noOpChildProcess as unknown as ChildProcess);
    Process.spawn('node', []);
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ source: 'process', message: 'spawned' }));
    expect(logger.debug).not.toHaveBeenCalledWith(expect.objectContaining({ message: 'spawned' }));
  });

  it('documents error while spawning', () => {
    const spawnError = new Error('KO');
    vi.mocked(spawn).mockImplementationOnce(() => {
      throw spawnError;
    });
    try {
      Process.spawn('node', []);
      expect.unreachable();
    } catch (error) {
      expect(error).toStrictEqual(spawnError);
    }
    expect(logger.error).toHaveBeenCalledWith({
      source: 'process',
      message: 'spawn failed',
      data: { command: 'node', arguments: [], options: {} },
      error: spawnError
    });
  });

  it('documents error while spawning (Exit.shutdown in progress)', () => {
    const exitError = new ExitShutdownError();
    vi.mocked(Exit.registerAsyncTask).mockImplementationOnce(() => {
      throw exitError;
    });
    try {
      Process.spawn('node', []);
      expect.unreachable();
    } catch (error) {
      expect(error).toStrictEqual(exitError);
    }
    expect(logger.error).toHaveBeenCalledWith({
      source: 'process',
      message: 'spawn failed',
      data: { command: 'node', arguments: [], options: {} },
      error: exitError
    });
  });

  it('collects, documents and consolidates stdout', () => {
    const childProcess = Process.spawn('node', []);
    mockChildProcess?.emitStdout('data', 'a');
    mockChildProcess?.emitStdout('data', 'b');
    mockChildProcess?.emitStdout('data', 'c');
    expect(logger.info).toHaveBeenCalledWith({
      source: 'process/stdout',
      processId: childProcess.pid,
      message: 'a'
    });
    expect(childProcess.stdout).toStrictEqual('abc');
  });

  it('collects, documents and consolidates stderr', () => {
    const childProcess = Process.spawn('node', []);
    mockChildProcess?.emitStderr('data', 'a');
    mockChildProcess?.emitStderr('data', 'b');
    mockChildProcess?.emitStderr('data', 'c');
    expect(logger.error).toHaveBeenCalledWith({
      source: 'process/stderr',
      processId: childProcess.pid,
      message: 'b'
    });
    expect(childProcess.stderr).toStrictEqual('abc');
  });

  describe('onMessage', () => {
    it('enables ipc and registers the handler', () => {
      const onMessage = vi.fn();
      Process.spawn('node', [], { onMessage });
      expect(spawn).toHaveBeenCalledWith(process.argv[0], [], { stdio: ['pipe', 'pipe', 'pipe', 'ipc'] });
      expect(mockChildProcess?.on).toHaveBeenCalledWith('message', onMessage);
    });

    it('preserves an existing array stdio when adding ipc', () => {
      const onMessage = vi.fn();
      Process.spawn('node', [], { stdio: ['pipe', 'inherit', 'inherit'], onMessage });
      expect(spawn).toHaveBeenCalledWith(process.argv[0], [], {
        stdio: ['pipe', 'inherit', 'inherit', 'ipc']
      });
    });

    it('forwards child process messages to the handler', () => {
      const onMessage = vi.fn();
      Process.spawn('node', [], { onMessage });
      const MESSAGE = { type: 'ping', value: 42 };
      mockChildProcess?.emit('message', MESSAGE);
      expect(onMessage).toHaveBeenCalledWith(MESSAGE);
    });

    it('does not set up ipc or message handler without onMessage', () => {
      Process.spawn('node', []);
      expect(spawn).toHaveBeenCalledWith(process.argv[0], [], {});
      expect(mockChildProcess?.on).not.toHaveBeenCalledWith('message', expect.anything());
    });
  });

  for (const code of [0, undefined, 1, -1]) {
    it(`documents process termination (${code ?? 'none'})`, async () => {
      const childProcess = Process.spawn('node', []);
      mockChildProcess?.emit('close', code);
      await childProcess.closed;
      const resolvedCode = code ?? 0;
      const logLevel = resolvedCode === 0 ? 'debug' : 'warn';
      expect(logger[logLevel]).toHaveBeenCalledWith({
        source: 'process',
        processId: childProcess.pid,
        message: 'closed',
        data: { code: resolvedCode }
      });
      expect(childProcess.code).toStrictEqual(resolvedCode);
    });
  }
});

describe('asynchronous task', () => {
  it('registers itself as an async task', () => {
    Process.spawn('node', []);
    expect(Exit.registerAsyncTask).toHaveBeenCalledWith({
      name: expect.stringMatching(/^Process.spawn\(/) as string,
      stop: expect.any(Function) as () => void
    });
  });

  it('uses kill to stop the process', async () => {
    const childProcess = Process.spawn('whatever', []) as ProcessType;
    vi.mocked(childProcess.kill).mockResolvedValueOnce();
    const stopped = __lastRegisteredExitAsyncTask.stop();
    expect(childProcess.kill).toHaveBeenCalled();
    mockChildProcess?.emit('close', 0);
    await stopped;
    expect(__unregisterExitAsyncTask).toHaveBeenCalled();
  });
});

describe('kill', () => {
  let childProcess: ProcessType;

  beforeEach(() => {
    childProcess = Process.spawn('whatever', []) as ProcessType;
  });

  describe('win32', () => {
    beforeEach(() => {
      vi.mocked(Host.platform).mockReturnValue('win32');
    });

    it('uses taskkill', async () => {
      vi.mocked(spawn).mockImplementationOnce(() => {
        let closeHandler: () => void | undefined;
        setTimeout(() => {
          closeHandler?.();
        }, 0);
        return {
          on: (event: string, callback: () => void) => {
            expect(event).toStrictEqual('close');
            closeHandler = callback;
          }
        } as ChildProcess;
      });
      const killed = childProcess.kill();
      expect(spawn).toHaveBeenCalledWith('taskkill', ['/F', '/T', '/PID', childProcess.pid.toString()], {
        windowsHide: true
      });
      await killed;
    });

    it('logs failure to kill', async () => {
      const error = new Error('KO');
      vi.mocked(spawn).mockImplementationOnce(() => {
        throw error;
      });
      await childProcess.kill();
      expect(logger.debug).toHaveBeenCalledWith({
        source: 'process',
        processId: childProcess.pid,
        message: 'unable to kill',
        error
      });
    });
  });

  describe('linux-like', () => {
    beforeEach(() => {
      vi.mocked(Host.platform).mockReturnValue('linux');
    });

    it('first tries to kill the process tree', async () => {
      const killed = childProcess.kill();
      expect(process.kill).toHaveBeenCalledWith(-childProcess.pid);
      expect(process.kill).not.toHaveBeenCalledWith(childProcess.pid);
      await killed;
    });

    it('kills the process only if the tree cannot be killed', async () => {
      vi.mocked(process.kill).mockImplementationOnce(() => {
        throw new Error('NOPE');
      });
      const killed = childProcess.kill();
      expect(process.kill).toHaveBeenCalledWith(-childProcess.pid);
      expect(process.kill).toHaveBeenCalledWith(childProcess.pid);
      await killed;
    });

    it('logs a warn when group kill fails and falls back to pid-only kill', async () => {
      vi.mocked(process.kill).mockImplementationOnce(() => {
        throw new Error('ESRCH');
      });
      await childProcess.kill();
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({
          source: 'process',
          processId: childProcess.pid,
          message: expect.stringContaining('group kill failed') as string
        })
      );
      expect(process.kill).toHaveBeenCalledWith(childProcess.pid);
    });

    it('logs warn and swallows when both group kill and pid kill throw', async () => {
      vi.mocked(process.kill).mockImplementation(() => {
        throw new Error('ESRCH');
      });
      await childProcess.kill();
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ source: 'process', message: expect.stringContaining('group kill failed') as string })
      );
      expect(logger.debug).not.toHaveBeenCalledWith(expect.objectContaining({ message: 'unable to kill' }));
    });

    describe('SIGKILL escalation', () => {
      beforeEach(() => {
        vi.useFakeTimers();
      });

      afterEach(() => {
        vi.useRealTimers();
      });

      it('escalates to SIGKILL when the process does not exit within the grace period', async () => {
        await childProcess.kill();
        expect(process.kill).not.toHaveBeenCalledWith(-childProcess.pid, 'SIGKILL');
        vi.advanceTimersByTime(60_000);
        expect(process.kill).toHaveBeenCalledWith(-childProcess.pid, 'SIGKILL');
      });

      it('does not escalate to SIGKILL when the process exits within the grace period', async () => {
        await childProcess.kill();
        mockChildProcess!.emit('close', 0);
        vi.advanceTimersByTime(60_000);
        expect(process.kill).not.toHaveBeenCalledWith(-childProcess.pid, 'SIGKILL');
      });
    });
  });
});

describe('sleep', () => {
  it('resolves after the specified delay', async () => {
    vi.useFakeTimers();
    const promise = Process.sleep(100);
    await vi.advanceTimersByTimeAsync(100);
    await expect(promise).resolves.toBeUndefined();
    vi.useRealTimers();
  });
});
