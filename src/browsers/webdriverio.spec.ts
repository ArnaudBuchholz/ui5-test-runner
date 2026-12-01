import { it, expect, vi, beforeEach, describe } from 'vitest';
import { Npm } from '../Npm.js';
import { logger } from '../platform/index.js';
import type { Configuration } from '../configuration/Configuration.js';
import { factory } from './webdriverio.js';
import * as networkResponse from './networkResponse.js';

const NO_CONFIGURATION = { reportDir: '/test/report' } as unknown as Configuration;

const npmImportSpy = vi.spyOn(Npm, 'import');

const makeRemoteBrowser = () => {
  type NetworkResponseStartedListener = (entry: unknown) => void;
  const listeners: Record<string, NetworkResponseStartedListener[]> = {};
  return {
    capabilities: { browserName: 'chrome', browserVersion: '120' },
    on: vi.fn((event: string, listener: NetworkResponseStartedListener) => {
      listeners[event] ??= [];
      listeners[event].push(listener);
    }),
    off: vi.fn(),
    sessionSubscribe: vi.fn().mockResolvedValue(undefined),
    emit: (event: string, data: unknown) => {
      const eventListeners = listeners[event] ?? [];
      for (const l of eventListeners) l(data);
    },
    getWindowHandle: vi.fn().mockResolvedValue('handle-1'),
    getWindowHandles: vi.fn().mockResolvedValue(['handle-1']),
    switchToWindow: vi.fn().mockResolvedValue(undefined),
    browsingContextCreate: vi.fn().mockResolvedValue({ context: 'ctx-1' }),
    browsingContextClose: vi.fn().mockResolvedValue(undefined),
    browsingContextNavigate: vi.fn().mockResolvedValue(undefined),
    scriptAddPreloadScript: vi.fn().mockResolvedValue(undefined),
    url: vi.fn().mockResolvedValue(undefined),
    execute: vi.fn().mockResolvedValue(undefined),
    saveScreenshot: vi.fn().mockResolvedValue(undefined),
    deleteSession: vi.fn().mockResolvedValue(undefined)
  };
};

const makeMockLoglevel = () => ({
  default: {
    getLoggers: vi.fn().mockReturnValue({})
  }
});

const handleNetworkResponseSpy = vi.spyOn(networkResponse, 'handleNetworkResponse').mockReturnValue(undefined);

beforeEach(() => {
  vi.clearAllMocks();
  npmImportSpy.mockResolvedValue(undefined);
  handleNetworkResponseSpy.mockReturnValue(undefined);
});

it('falls back to pageId -1 when network.responseStarted event has context: null', async () => {
  const remoteBrowser = makeRemoteBrowser();
  const mockLoglevel = makeMockLoglevel();
  npmImportSpy.mockImplementation((_config: Configuration, moduleName: string) => {
    return moduleName === 'loglevel'
      ? Promise.resolve(mockLoglevel)
      : Promise.resolve({ remote: vi.fn().mockResolvedValue(remoteBrowser) });
  });
  const browser = await factory(NO_CONFIGURATION);
  await browser.setup({});
  remoteBrowser.emit('network.responseStarted', {
    context: null,
    request: { url: 'https://example.com', method: 'GET', headers: [] },
    response: { status: 200, headers: [] }
  });
  expect(handleNetworkResponseSpy).toHaveBeenCalledWith(-1, 'https://example.com', 'GET', 200, {}, {});
  expect(logger.debug).toHaveBeenCalledWith(expect.objectContaining({ source: 'webdriverio' }));
});

it('does not set WDIO_LOG_PATH', async () => {
  const remoteBrowser = makeRemoteBrowser();
  npmImportSpy.mockImplementation((_config: Configuration, moduleName: string) => {
    return moduleName === 'loglevel'
      ? Promise.resolve(makeMockLoglevel())
      : Promise.resolve({ remote: vi.fn().mockResolvedValue(remoteBrowser) });
  });
  const browser = await factory(NO_CONFIGURATION);
  await browser.setup({});
  expect(process.env['WDIO_LOG_PATH']).toBeUndefined();
});

describe('when a webdriverio logger is patched', () => {
  const makeTrackedLogger = () => {
    let captured: ((methodName: string, level: number, name: string) => (...arguments_: unknown[]) => void) | undefined;
    return {
      logger: {
        get methodFactory() {
          return captured!;
        },
        set methodFactory(f: typeof captured) {
          captured = f;
        },
        getLevel: vi.fn().mockReturnValue(1),
        setLevel: vi.fn()
      },
      getFactory: () => captured
    };
  };

  it('rebuilds the logger by calling setLevel after patching', async () => {
    const { logger: trackedLogger } = makeTrackedLogger();
    npmImportSpy.mockImplementation((_config: Configuration, moduleName: string) => {
      return moduleName === 'loglevel'
        ? Promise.resolve({ default: { getLoggers: () => ({ wdio: trackedLogger }) } })
        : Promise.resolve({ remote: vi.fn().mockResolvedValue(makeRemoteBrowser()) });
    });
    const browser = await factory(NO_CONFIGURATION);
    await browser.setup({});
    expect(trackedLogger.setLevel).toHaveBeenCalledWith(1);
  });

  it('routes trace/debug/info to logger.debug', async () => {
    const { logger: trackedLogger, getFactory } = makeTrackedLogger();
    npmImportSpy.mockImplementation((_config: Configuration, moduleName: string) => {
      return moduleName === 'loglevel'
        ? Promise.resolve({ default: { getLoggers: () => ({ wdio: trackedLogger }) } })
        : Promise.resolve({ remote: vi.fn().mockResolvedValue(makeRemoteBrowser()) });
    });
    const browser = await factory(NO_CONFIGURATION);
    await browser.setup({});
    getFactory()!('debug', 1, 'wdio')('hello');
    expect(logger.debug).toHaveBeenCalledWith({ source: 'webdriverio', message: 'hello' });
  });

  it('routes warn to logger.warn', async () => {
    const { logger: trackedLogger, getFactory } = makeTrackedLogger();
    npmImportSpy.mockImplementation((_config: Configuration, moduleName: string) => {
      return moduleName === 'loglevel'
        ? Promise.resolve({ default: { getLoggers: () => ({ wdio: trackedLogger }) } })
        : Promise.resolve({ remote: vi.fn().mockResolvedValue(makeRemoteBrowser()) });
    });
    const browser = await factory(NO_CONFIGURATION);
    await browser.setup({});
    getFactory()!('warn', 2, 'wdio')('something odd');
    expect(logger.warn).toHaveBeenCalledWith({ source: 'webdriverio', message: 'something odd' });
  });

  it('routes error to logger.error', async () => {
    const { logger: trackedLogger, getFactory } = makeTrackedLogger();
    npmImportSpy.mockImplementation((_config: Configuration, moduleName: string) => {
      return moduleName === 'loglevel'
        ? Promise.resolve({ default: { getLoggers: () => ({ wdio: trackedLogger }) } })
        : Promise.resolve({ remote: vi.fn().mockResolvedValue(makeRemoteBrowser()) });
    });
    const browser = await factory(NO_CONFIGURATION);
    await browser.setup({});
    getFactory()!('error', 3, 'wdio')('boom');
    expect(logger.error).toHaveBeenCalledWith({ source: 'webdriverio', message: 'boom' });
  });

  it('strips ANSI escape sequences from messages', async () => {
    const { logger: trackedLogger, getFactory } = makeTrackedLogger();
    npmImportSpy.mockImplementation((_config: Configuration, moduleName: string) => {
      return moduleName === 'loglevel'
        ? Promise.resolve({ default: { getLoggers: () => ({ wdio: trackedLogger }) } })
        : Promise.resolve({ remote: vi.fn().mockResolvedValue(makeRemoteBrowser()) });
    });
    const browser = await factory(NO_CONFIGURATION);
    await browser.setup({});
    getFactory()!('debug', 1, 'wdio')('\u{1B}[32mDEBUG\u{1B}[39m \u{1B}[97mwdio:\u{1B}[39m', 'page loaded');
    expect(logger.debug).toHaveBeenCalledWith({ source: 'webdriverio', message: 'DEBUG wdio: page loaded' });
  });

  it('silences empty messages after ANSI stripping', async () => {
    const { logger: trackedLogger, getFactory } = makeTrackedLogger();
    npmImportSpy.mockImplementation((_config: Configuration, moduleName: string) => {
      return moduleName === 'loglevel'
        ? Promise.resolve({ default: { getLoggers: () => ({ wdio: trackedLogger }) } })
        : Promise.resolve({ remote: vi.fn().mockResolvedValue(makeRemoteBrowser()) });
    });
    const browser = await factory(NO_CONFIGURATION);
    await browser.setup({});
    vi.mocked(logger.debug).mockClear();
    getFactory()!('debug', 1, 'wdio')('\u{1B}[32m\u{1B}[39m');
    expect(logger.debug).not.toHaveBeenCalled();
  });

  it('does not call setLevel during shutdown', async () => {
    const { logger: trackedLogger } = makeTrackedLogger();
    npmImportSpy.mockImplementation((_config: Configuration, moduleName: string) => {
      return moduleName === 'loglevel'
        ? Promise.resolve({ default: { getLoggers: () => ({ wdio: trackedLogger }) } })
        : Promise.resolve({ remote: vi.fn().mockResolvedValue(makeRemoteBrowser()) });
    });
    const browser = await factory(NO_CONFIGURATION);
    await browser.setup({});
    trackedLogger.setLevel.mockClear();
    await browser.shutdown();
    expect(trackedLogger.setLevel).not.toHaveBeenCalled();
  });

  it('patches loglevel loggers before calling remote()', async () => {
    const callOrder: string[] = [];
    const { logger: trackedLogger } = makeTrackedLogger();
    trackedLogger.setLevel = vi.fn(() => {
      callOrder.push('setLevel');
    });
    npmImportSpy.mockImplementation((_config: Configuration, moduleName: string) => {
      if (moduleName === 'loglevel') {
        return Promise.resolve({ default: { getLoggers: () => ({ wdio: trackedLogger }) } });
      }
      const remoteMock = vi.fn().mockImplementation(() => {
        callOrder.push('remote');
        return Promise.resolve(makeRemoteBrowser());
      });
      return Promise.resolve({ remote: remoteMock });
    });
    const browser = await factory(NO_CONFIGURATION);
    await browser.setup({});
    expect(callOrder).toEqual(['setLevel', 'remote']);
  });
});
