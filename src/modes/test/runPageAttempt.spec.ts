import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { agentStateMessage, runPageAttempt } from './runPageAttempt.js';
import type { AttemptParameters } from './runPageAttempt.js';
import type { AgentState } from '../../types/AgentState.js';
import type { Configuration } from '../../configuration/Configuration.js';
import type { IParallelizeContext } from '../../utils/shared/parallelize.js';
import { Http, logger, Process } from '../../platform/index.js';

vi.mock('./agent.js', () => ({ getAgentSource: vi.fn().mockResolvedValue('AGENT_SRC') }));
vi.mock('./browser.js', () => ({ getBrowser: vi.fn() }));
vi.mock('./browserConfig.js', () => ({ getBrowserConfigScript: vi.fn(() => 'CONFIG_SCRIPT') }));
vi.mock('./coverage/index.js', () => ({ collect: vi.fn().mockResolvedValue(undefined) }));
vi.mock('../../utils/node/timeout.js', () => ({
  getEffectiveTimeout: vi.fn(() => 0),
  isGloballyTimedOut: vi.fn(() => false)
}));

import { getBrowser } from './browser.js';
import { collect } from './coverage/index.js';
import { getBrowserConfigScript } from './browserConfig.js';
import { getEffectiveTimeout } from '../../utils/node/timeout.js';

const LOADING_STATE = { done: false, type: undefined } satisfies AgentState;
const UNKNOWN_STATE = { done: true, type: 'unknown' } satisfies AgentState;
const SUITE_STATE = { done: true, type: 'suite', pages: ['/a.html', '/b.html'] } satisfies AgentState;
const QUNIT_IN_PROGRESS = {
  done: false,
  type: 'QUnit',
  isOpa: false,
  executed: 3,
  errors: 0,
  total: 10,
  pendingScreenshot: false
} satisfies AgentState;
const QUNIT_DONE = {
  done: true,
  type: 'QUnit',
  isOpa: false,
  executed: 10,
  errors: 0,
  total: 10,
  pendingScreenshot: false
} satisfies AgentState;
const OPA_IN_PROGRESS = {
  done: false,
  type: 'QUnit',
  isOpa: true,
  executed: 1,
  errors: 0,
  total: 5,
  pendingScreenshot: false
} satisfies AgentState;
const OPA_DONE = {
  done: true,
  type: 'QUnit',
  isOpa: true,
  executed: 5,
  errors: 0,
  total: 5,
  pendingScreenshot: false
} satisfies AgentState;

const EMPTY_RESULTS = { summary: { passed: 0, failed: 0, tests: 0, duration: 0 }, tests: [] };
const HAPPY_RESULTS = { summary: { passed: 10, failed: 0, tests: 10, duration: 100 }, tests: [] };
const FAILED_RESULTS = { summary: { passed: 9, failed: 1, tests: 10, duration: 100 }, tests: [] };
const PAGE_URL = 'http://localhost/test/page.html';

describe('agentStateMessage', () => {
  it('returns loading when type is undefined', () => {
    expect(agentStateMessage(LOADING_STATE)).toBe('agent state: loading');
  });

  it('returns unknown when type is unknown', () => {
    expect(agentStateMessage(UNKNOWN_STATE)).toBe('agent state: unknown');
  });

  it('returns suite done', () => {
    expect(agentStateMessage(SUITE_STATE)).toBe('agent state: suite done');
  });

  it('returns QUnit progress when not done', () => {
    expect(agentStateMessage(QUNIT_IN_PROGRESS)).toBe('agent state: QUnit 3/10');
  });

  it('returns QUnit done with final counts', () => {
    expect(agentStateMessage(QUNIT_DONE)).toBe('agent state: QUnit done 10/10');
  });

  it('returns OPA progress for OPA tests', () => {
    expect(agentStateMessage(OPA_IN_PROGRESS)).toBe('agent state: OPA 1/5');
  });
});

const makePage = () => ({
  eval: vi.fn(),
  screenshot: vi.fn(),
  close: vi.fn().mockResolvedValue(undefined)
});

const makeContext = (): IParallelizeContext => ({
  stop: vi.fn(),
  stopRequested: false
});

const makeConfig = (overrides: Record<string, unknown> = {}): Configuration =>
  ({
    screenshot: false,
    pageTimeout: 0,
    globalTimeout: 0,
    retry: 0,
    ...overrides
  }) as unknown as Configuration;

describe('runPageAttempt', () => {
  const handlePendingScreenshot = vi.fn().mockResolvedValue(undefined);
  const handleFailureScreenshot = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(Process.sleep).mockResolvedValue(undefined);
    vi.mocked(Http.fetch).mockResolvedValue({ ok: true, status: 200 } as Response);
    handlePendingScreenshot.mockResolvedValue(undefined);
    handleFailureScreenshot.mockResolvedValue(undefined);
  });

  const setupPage = (evalSequence: unknown[]) => {
    const page = makePage();
    let mock = page.eval;
    for (const value of evalSequence) {
      mock = mock.mockResolvedValueOnce(value);
    }
    vi.mocked(getBrowser).mockReturnValue({ newWindow: vi.fn().mockResolvedValue(page) } as never);
    return page;
  };

  const run = async (overrides: Record<string, unknown> = {}, urls: string[] = []) => {
    const parameters: AttemptParameters = {
      configuration: makeConfig(overrides),
      url: PAGE_URL,
      urls,
      startTime: 0,
      retryAttempt: 0,
      stopSignal: new AbortController().signal,
      handlePendingScreenshot,
      handleFailureScreenshot
    };
    return runPageAttempt.call(makeContext(), parameters);
  };

  it('returns passed with results when the page completes without failures', async () => {
    setupPage([QUNIT_DONE, HAPPY_RESULTS]);
    const outcome = await run();
    expect(outcome).toMatchObject({ status: 'passed', results: HAPPY_RESULTS });
  });

  it('passes the retry attempt to the browser config script', async () => {
    setupPage([QUNIT_DONE, HAPPY_RESULTS]);
    const parameters: AttemptParameters = {
      configuration: makeConfig(),
      url: PAGE_URL,
      urls: [],
      startTime: 0,
      retryAttempt: 3,
      stopSignal: new AbortController().signal,
      handlePendingScreenshot,
      handleFailureScreenshot
    };
    await runPageAttempt.call(makeContext(), parameters);
    expect(getBrowserConfigScript).toHaveBeenCalledWith(expect.any(Number), 3);
  });

  it('returns a crashed failure when the browser crashed during the loop', async () => {
    const page = makePage();
    const crashed = new AbortController();
    crashed.abort();
    page.eval.mockResolvedValue(QUNIT_DONE);
    vi.mocked(getBrowser).mockReturnValue({
      newWindow: vi.fn().mockResolvedValue({ ...page, crashed: crashed.signal })
    } as never);
    const outcome = await run();
    expect(outcome).toMatchObject({ status: 'failed', crashed: true });
  });

  it('returns a crashed failure when eval throws after the browser crashed', async () => {
    const page = makePage();
    const crashed = new AbortController();
    crashed.abort();
    page.eval.mockRejectedValue(new Error('Target closed'));
    vi.mocked(getBrowser).mockReturnValue({
      newWindow: vi.fn().mockResolvedValue({ ...page, crashed: crashed.signal })
    } as never);
    const outcome = await run();
    expect(outcome).toMatchObject({ status: 'failed', crashed: true });
  });

  it('returns a non-crashed failure when eval throws without a crash', async () => {
    const page = makePage();
    page.eval.mockRejectedValue(new Error('boom'));
    vi.mocked(getBrowser).mockReturnValue({ newWindow: vi.fn().mockResolvedValue(page) } as never);
    const outcome = await run();
    expect(outcome).toMatchObject({ status: 'failed', crashed: false });
  });

  it('returns failed with results when the agent reports failures', async () => {
    setupPage([QUNIT_DONE, FAILED_RESULTS]);
    const outcome = await run();
    expect(outcome).toMatchObject({ status: 'failed', crashed: false, results: FAILED_RESULTS });
  });

  it('returns suite and pushes resolved page URLs when state is a suite', async () => {
    setupPage([{ done: true, type: 'suite', pages: ['page1.html'] } satisfies AgentState, EMPTY_RESULTS]);
    const urls: string[] = [];
    const outcome = await run({}, urls);
    expect(outcome.status).toBe('suite');
    expect(urls).toContain(new URL('page1.html', PAGE_URL).href);
  });

  it('collects coverage before classifying the outcome', async () => {
    setupPage([QUNIT_DONE, HAPPY_RESULTS]);
    await run();
    expect(collect).toHaveBeenCalled();
  });

  it('returns failed with a fetch message when the page fetch fails', async () => {
    vi.mocked(Http.fetch).mockResolvedValue({ ok: false, status: 404 } as Response);
    const outcome = await run();
    expect(outcome).toMatchObject({
      status: 'failed',
      crashed: false,
      reportMessage: 'An error occurred while fetching the URL'
    });
    expect(outcome).not.toHaveProperty('results');
  });

  it('logs progress with remove when the fetch fails', async () => {
    vi.mocked(Http.fetch).mockRejectedValue(new Error('network error'));
    await run();
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ remove: true }) as unknown })
    );
  });

  it('sends a Basic Authorization header when credentials are configured', async () => {
    setupPage([QUNIT_DONE, HAPPY_RESULTS]);
    await run({ browserBasicAuthUsername: 'admin', browserBasicAuthPassword: { reveal: () => 's3cret' } });
    const expectedCredentials = Buffer.from('admin:s3cret').toString('base64');
    expect(Http.fetch).toHaveBeenCalledWith(
      PAGE_URL,
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: `Basic ${expectedCredentials}` }) as unknown
      })
    );
  });

  it('returns failed with an unexpected-error report when newWindow throws', async () => {
    vi.mocked(getBrowser).mockReturnValue({
      newWindow: vi.fn().mockRejectedValue(new Error('launch failed'))
    } as never);
    const outcome = await run();
    expect(outcome).toMatchObject({ status: 'failed', crashed: false, reportMessage: 'An unexpected error occurred' });
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'unexpected error while running page' })
    );
  });

  it('logs an error and breaks the loop when the state read throws', async () => {
    const page = makePage();
    page.eval.mockRejectedValueOnce(new Error('eval failed')).mockResolvedValueOnce(EMPTY_RESULTS);
    vi.mocked(getBrowser).mockReturnValue({ newWindow: vi.fn().mockResolvedValue(page) } as never);
    await run();
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'an error occurred' }));
  });

  it('returns failed with results and an uncaught-error report when an uncaught error occurs', async () => {
    setupPage([
      {
        done: false,
        type: 'QUnit',
        isOpa: false,
        executed: 0,
        errors: 1,
        total: 5,
        pendingScreenshot: false as const,
        uncaughtErrors: [{ name: 'Error', message: 'boom', stack: 'at /app/test.js', event: 'error' }]
      } satisfies AgentState,
      HAPPY_RESULTS
    ]);
    const outcome = await run();
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'uncaught error' }));
    expect(outcome.status).toBe('failed');
    const failed = outcome as Extract<typeof outcome, { status: 'failed' }>;
    expect(failed.results).toBe(HAPPY_RESULTS);
  });

  it('carries the uncaught-error detail as the report message and error', async () => {
    setupPage([
      {
        done: false,
        type: 'QUnit',
        isOpa: false,
        executed: 0,
        errors: 1,
        total: 5,
        pendingScreenshot: false as const,
        uncaughtErrors: [{ name: 'Error', message: 'boom', stack: 'at /app/test.js', event: 'error' }]
      } satisfies AgentState,
      HAPPY_RESULTS
    ]);
    const outcome = await run();
    const failed = outcome as Extract<typeof outcome, { status: 'failed' }>;
    expect(failed.reportMessage).toContain('Error: boom');
    expect(failed.error).toMatchObject({ message: 'boom', stack: 'at /app/test.js' });
  });

  it('logs warn and does not fail when the uncaught error is the expected QUnit one', async () => {
    setupPage([
      {
        done: false,
        type: 'QUnit',
        isOpa: false,
        executed: 0,
        errors: 0,
        total: 5,
        pendingScreenshot: false as const,
        uncaughtErrors: [
          {
            name: 'Error',
            message: 'Called start() outside of a test context too many times',
            stack: 'at /sap/ui/thirdparty/qunit-2.js',
            event: 'error'
          }
        ]
      } satisfies AgentState,
      QUNIT_DONE,
      HAPPY_RESULTS
    ]);
    const outcome = await run();
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ message: 'uncaught error (expected)' }));
    expect(outcome.status).toBe('passed');
  });

  it('treats the expected QUnit error from the unversioned qunit.js path as expected', async () => {
    setupPage([
      {
        done: false,
        type: 'QUnit',
        isOpa: false,
        executed: 0,
        errors: 0,
        total: 5,
        pendingScreenshot: false as const,
        uncaughtErrors: [
          {
            name: 'Error',
            message: 'Called start() outside of a test context too many times',
            stack: 'at /sap/ui/thirdparty/qunit.js',
            event: 'error'
          }
        ]
      } satisfies AgentState,
      QUNIT_DONE,
      HAPPY_RESULTS
    ]);
    await run();
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ message: 'uncaught error (expected)' }));
  });

  it('fails the page for the start() message when it has no stack', async () => {
    setupPage([
      {
        done: false,
        type: 'QUnit',
        isOpa: false,
        executed: 0,
        errors: 1,
        total: 5,
        pendingScreenshot: false as const,
        uncaughtErrors: [
          { name: 'Error', message: 'Called start() outside of a test context too many times', event: 'error' }
        ]
      } satisfies AgentState,
      EMPTY_RESULTS
    ]);
    const outcome = await run();
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'uncaught error' }));
    expect(outcome.status).toBe('failed');
  });

  it('reports only the first error when several uncaught errors arrive together', async () => {
    setupPage([
      {
        done: false,
        type: 'QUnit',
        isOpa: false,
        executed: 0,
        errors: 2,
        total: 5,
        pendingScreenshot: false as const,
        uncaughtErrors: [
          { name: 'Error', message: 'first', stack: 'at /app/first.js', event: 'error' },
          { name: 'Error', message: 'second', stack: 'at /app/second.js', event: 'error' }
        ]
      } satisfies AgentState,
      EMPTY_RESULTS
    ]);
    const outcome = await run();
    const failed = outcome as Extract<typeof outcome, { status: 'failed' }>;
    expect(failed.error).toMatchObject({ message: 'first', stack: 'at /app/first.js' });
  });

  it('does not re-report uncaught errors that were already counted on a previous poll', async () => {
    const errorState = {
      done: false,
      type: 'QUnit',
      isOpa: false,
      executed: 0,
      errors: 1,
      total: 5,
      pendingScreenshot: false as const,
      uncaughtErrors: [{ name: 'Error', message: 'boom', stack: 'at /app/test.js', event: 'error' }]
    } satisfies AgentState;
    setupPage([errorState, errorState, EMPTY_RESULTS]);
    await run();
    const uncaughtErrorLogs = vi
      .mocked(logger.error)
      .mock.calls.filter(([attributes]) => (attributes as { message: string }).message === 'uncaught error');
    expect(uncaughtErrorLogs).toHaveLength(1);
  });

  it('skips re-evaluating ignored uncaught errors already counted on a previous poll', async () => {
    const ignoredState = {
      done: false,
      type: 'QUnit',
      isOpa: false,
      executed: 0,
      errors: 0,
      total: 5,
      pendingScreenshot: false as const,
      uncaughtErrors: [{ name: 'Error', message: 'boom', stack: 'at /app/test.js', event: 'error' }]
    } satisfies AgentState;
    setupPage([ignoredState, ignoredState, QUNIT_DONE, HAPPY_RESULTS]);
    const outcome = await run({ ignoreUncaughtErrors: true });
    const ignoredWarnLogs = vi
      .mocked(logger.warn)
      .mock.calls.filter(([attributes]) => (attributes as { message: string }).message === 'uncaught error (ignored)');
    expect(ignoredWarnLogs).toHaveLength(1);
    expect(outcome.status).toBe('passed');
  });

  it('logs warn with "uncaught error (ignored)" when ignoreUncaughtErrors is set and event is error', async () => {
    setupPage([
      {
        done: false,
        type: 'QUnit',
        isOpa: false,
        executed: 0,
        errors: 0,
        total: 5,
        pendingScreenshot: false as const,
        uncaughtErrors: [{ name: 'Error', message: 'boom', stack: 'at /app/test.js', event: 'error' }]
      } satisfies AgentState,
      QUNIT_DONE,
      HAPPY_RESULTS
    ]);
    await run({ ignoreUncaughtErrors: true });
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ message: 'uncaught error (ignored)' }));
  });

  it('logs warn with "unhandled rejection (ignored)" when ignoreUnhandledRejections is set', async () => {
    setupPage([
      {
        done: false,
        type: 'QUnit',
        isOpa: false,
        executed: 0,
        errors: 0,
        total: 5,
        pendingScreenshot: false as const,
        uncaughtErrors: [
          { name: 'UnhandledPromiseRejection', message: 'oops', stack: 'at /app/test.js', event: 'unhandledrejection' }
        ]
      } satisfies AgentState,
      QUNIT_DONE,
      HAPPY_RESULTS
    ]);
    await run({ ignoreUnhandledRejections: true });
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ message: 'unhandled rejection (ignored)' }));
  });

  it('fails the page when ignoreUncaughtErrors is set but the event is unhandledrejection', async () => {
    setupPage([
      {
        done: false,
        type: 'QUnit',
        isOpa: false,
        executed: 0,
        errors: 1,
        total: 5,
        pendingScreenshot: false as const,
        uncaughtErrors: [
          { name: 'UnhandledPromiseRejection', message: 'oops', stack: 'at /app/test.js', event: 'unhandledrejection' }
        ]
      } satisfies AgentState,
      EMPTY_RESULTS
    ]);
    const outcome = await run({ ignoreUncaughtErrors: true });
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'uncaught error' }));
    expect(outcome.status).toBe('failed');
  });

  it('logs error with "unable to detect page type" when the state type is unknown and done', async () => {
    setupPage([{ done: true, type: 'unknown' } satisfies AgentState, EMPTY_RESULTS]);
    await run();
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'unable to detect page type' }));
  });

  it('completes the attempt when an OPA in-progress state is followed by a done state', async () => {
    setupPage([OPA_IN_PROGRESS, OPA_DONE, EMPTY_RESULTS]);
    const outcome = await run();
    expect(outcome.status).toBe('passed');
  });

  it('calls handlePendingScreenshot when screenshot is enabled', async () => {
    setupPage([QUNIT_IN_PROGRESS, QUNIT_DONE, HAPPY_RESULTS]);
    await run({ screenshot: true });
    expect(handlePendingScreenshot).toHaveBeenCalled();
  });

  it('logs page.close failed and still returns an outcome when page.close rejects', async () => {
    const page = setupPage([QUNIT_DONE, HAPPY_RESULTS]);
    page.close.mockRejectedValue(new Error('close failed'));
    const outcome = await run();
    expect(outcome.status).toBe('passed');
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'page.close failed' }));
  });

  it('does not log the final remove progress when newWindow throws before the context exists', async () => {
    vi.mocked(getBrowser).mockReturnValue({
      newWindow: vi.fn().mockRejectedValue(new Error('launch failed'))
    } as never);
    await run();
    const progressRemoveCalls = vi
      .mocked(logger.info)
      .mock.calls.filter(
        ([attributes]) =>
          (attributes as { source: string }).source === 'progress' &&
          (attributes as { data?: { remove?: boolean } }).data?.remove === true &&
          (attributes as { data?: { max?: number } }).data?.max !== 0
      );
    expect(progressRemoveCalls).toHaveLength(0);
  });

  it('does not log progress when QUnit total is zero', async () => {
    setupPage([
      {
        done: false,
        type: 'QUnit',
        isOpa: false,
        executed: 0,
        errors: 0,
        total: 0,
        pendingScreenshot: false
      } satisfies AgentState,
      QUNIT_DONE,
      HAPPY_RESULTS
    ]);
    await run();
    const zeroValueProgressCalls = vi
      .mocked(logger.info)
      .mock.calls.filter(
        ([attributes]) =>
          (attributes as { source: string }).source === 'progress' &&
          (attributes as { data?: { value?: number; max?: number } }).data?.value === 0 &&
          (attributes as { data?: { max?: number } }).data?.max === 0 &&
          !(attributes as { data?: { remove?: boolean } }).data?.remove
      );
    expect(zeroValueProgressCalls).toHaveLength(0);
  });

  it('does not log progress when executed and total are unchanged between polls', async () => {
    setupPage([QUNIT_IN_PROGRESS, QUNIT_IN_PROGRESS, QUNIT_DONE, HAPPY_RESULTS]);
    await run();
    const nonRemoveProgressCallsWithMax10 = vi
      .mocked(logger.info)
      .mock.calls.filter(
        ([attributes]) =>
          (attributes as { source: string }).source === 'progress' &&
          (attributes as { data?: { max?: number } }).data?.max === 10 &&
          !(attributes as { data?: { remove?: boolean } }).data?.remove
      );
    expect(nonRemoveProgressCallsWithMax10).toHaveLength(2);
  });

  describe('page timeout', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.mocked(getEffectiveTimeout).mockReturnValue(0);
    });

    it('returns failed with a page-timeout report when the page timeout fires', async () => {
      vi.useFakeTimers();
      vi.mocked(getEffectiveTimeout).mockReturnValue(100);
      const page = makePage();
      const { promise: evalBlocker, resolve: releaseEval } = Promise.withResolvers<unknown>();
      page.eval.mockReturnValueOnce(evalBlocker).mockResolvedValue(EMPTY_RESULTS);
      vi.mocked(getBrowser).mockReturnValue({ newWindow: vi.fn().mockResolvedValue(page) } as never);
      const parameters: AttemptParameters = {
        configuration: makeConfig(),
        url: PAGE_URL,
        urls: [],
        startTime: 0,
        retryAttempt: 0,
        stopSignal: new AbortController().signal,
        handlePendingScreenshot,
        handleFailureScreenshot
      };
      const outcomePromise = runPageAttempt.call(makeContext(), parameters);
      await vi.advanceTimersByTimeAsync(200);
      releaseEval(EMPTY_RESULTS);
      const outcome = await outcomePromise;
      expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ message: 'page timed out' }));
      expect(outcome).toMatchObject({ status: 'failed', reportMessage: 'page timed out' });
    });
  });
});
