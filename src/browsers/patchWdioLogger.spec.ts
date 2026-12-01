import { it, expect, vi, describe, beforeEach } from 'vitest';
import { logger } from '../platform/index.js';
import { patchLoglevelRoot } from './patchWdioLogger.js';
import type { LoglevelRoot } from './patchWdioLogger.js';

const makeInstance = (namedLoggers: Record<string, LoglevelRoot> = {}): LoglevelRoot => ({
  methodFactory: vi.fn() as LoglevelRoot['methodFactory'],
  getLevel: vi.fn().mockReturnValue(1),
  setLevel: vi.fn(),
  getLoggers: vi.fn().mockReturnValue(namedLoggers)
});

beforeEach(() => {
  vi.clearAllMocks();
});

it('replaces the root logger methodFactory', () => {
  const root = makeInstance();
  const original = root.methodFactory;
  patchLoglevelRoot(root);
  expect(root.methodFactory).not.toBe(original);
});

it('rebuilds the root logger by calling setLevel after replacing its factory', () => {
  const root = makeInstance();
  patchLoglevelRoot(root);
  expect(root.setLevel).toHaveBeenCalledWith(1);
});

it('patches each named logger returned by getLoggers()', () => {
  const named = makeInstance();
  const original = named.methodFactory;
  patchLoglevelRoot(makeInstance({ wdio: named }));
  expect(named.methodFactory).not.toBe(original);
  expect(named.setLevel).toHaveBeenCalledWith(1);
});

describe('patched factory', () => {
  const invoke = (methodName: string, ...arguments_: unknown[]) => {
    const root = makeInstance();
    patchLoglevelRoot(root);
    root.methodFactory(methodName, 1, 'test')(...arguments_);
  };

  it('routes debug/info/trace to logger.debug', () => {
    invoke('debug', 'hello');
    expect(logger.debug).toHaveBeenCalledWith({ source: 'webdriverio', message: 'hello' });
  });

  it('routes warn to logger.warn', () => {
    invoke('warn', 'something odd');
    expect(logger.warn).toHaveBeenCalledWith({ source: 'webdriverio', message: 'something odd' });
  });

  it('routes error to logger.error', () => {
    invoke('error', 'boom');
    expect(logger.error).toHaveBeenCalledWith({ source: 'webdriverio', message: 'boom' });
  });

  it('strips ANSI escape sequences from messages', () => {
    invoke('debug', '\u{1B}[32mDEBUG\u{1B}[39m \u{1B}[97mwdio:\u{1B}[39m', 'page loaded');
    expect(logger.debug).toHaveBeenCalledWith({ source: 'webdriverio', message: 'DEBUG wdio: page loaded' });
  });

  it('silences messages that are empty after ANSI stripping', () => {
    invoke('debug', '\u{1B}[32m\u{1B}[39m');
    expect(logger.debug).not.toHaveBeenCalled();
  });
});
