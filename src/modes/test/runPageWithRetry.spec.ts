import { describe, it, expect, vi, beforeEach } from 'vitest';
import { makePageTask, reportError } from './runPageWithRetry.js';
import type { TestReportBuilder } from '../../utils/shared/TestReportBuilder.js';
import type { CommonTestReport } from '../../types/CommonTestReportFormat.js';
import type { Configuration } from '../../configuration/Configuration.js';
import type { IParallelizeContext } from '../../utils/shared/parallelize.js';
import type { AttemptOutcome } from './attemptOutcome.js';
import { Http, logger } from '../../platform/index.js';
import { ExitShutdownError } from '../../platform/Exit.js';
import { __lastRegisteredExitAsyncTask } from '../../platform/mock.js';

vi.mock('./screenshot.js', () => ({
  makeScreenshotHandlers: vi.fn(() => ({
    handlePendingScreenshot: vi.fn().mockResolvedValue(undefined),
    handleFailureScreenshot: vi.fn().mockResolvedValue(undefined)
  }))
}));
vi.mock('../../utils/node/timeout.js', () => ({ isGloballyTimedOut: vi.fn(() => false) }));
vi.mock('./report.js', () => ({ getReportBuilder: vi.fn() }));
vi.mock('./runPageAttempt.js', () => ({ runPageAttempt: vi.fn() }));
vi.mock('./coverage/index.js', () => ({ removeCollected: vi.fn().mockResolvedValue(undefined) }));
vi.mock('./browser.js', () => ({
  ensureBrowserAfterCrash: vi.fn().mockResolvedValue(undefined),
  getBrowserGeneration: vi.fn(() => 0)
}));

import { getReportBuilder } from './report.js';
import { isGloballyTimedOut } from '../../utils/node/timeout.js';
import { runPageAttempt } from './runPageAttempt.js';
import { removeCollected } from './coverage/index.js';
import { ensureBrowserAfterCrash } from './browser.js';

const PAGE_URL = 'http://localhost/test/page.html';
const HAPPY_RESULTS = {
  summary: { passed: 10, failed: 0, tests: 10, duration: 100 },
  tests: []
} as unknown as CommonTestReport['results'];
const FAILED_RESULTS = {
  summary: { passed: 9, failed: 1, tests: 10, duration: 100 },
  tests: []
} as unknown as CommonTestReport['results'];

const PASSED: AttemptOutcome = { status: 'passed', results: HAPPY_RESULTS, merge: { pageId: 1, type: 'qunit' } };
const FAILED_WITH_RESULTS: AttemptOutcome = {
  status: 'failed',
  message: 'test failure',
  crashed: false,
  results: FAILED_RESULTS,
  merge: { pageId: 1, type: 'qunit' }
};
const FAILED_INFRA: AttemptOutcome = {
  status: 'failed',
  message: 'An unexpected error occurred',
  crashed: false,
  reportMessage: 'An unexpected error occurred'
};

const makeBuilder = () => ({
  report: { results: { summary: { start: 0 } } },
  merge: vi.fn(),
  recordFlaky: vi.fn()
});

const makeContext = (): IParallelizeContext => ({
  stop: vi.fn(),
  stopRequested: false
});

const makeConfig = (overrides: Record<string, unknown> = {}): Configuration =>
  ({ globalTimeout: 0, retry: 0, ...overrides }) as unknown as Configuration;

describe('reportError', () => {
  it('reports a failed test with the given message', () => {
    const merge = vi.fn();
    vi.mocked(getReportBuilder).mockReturnValue({ merge } as unknown as TestReportBuilder);
    reportError(PAGE_URL, 'page timed out');
    expect(merge).toHaveBeenCalledOnce();
    const result = (merge.mock.calls[0] as [string, CommonTestReport['results']])[1];
    expect(result.tests[0]).toMatchObject({ status: 'failed', message: 'page timed out, check the logs' });
  });
});

describe('makePageTask', () => {
  let builder: ReturnType<typeof makeBuilder>;

  beforeEach(() => {
    vi.clearAllMocks();
    builder = makeBuilder();
    vi.mocked(getReportBuilder).mockReturnValue(builder as unknown as TestReportBuilder);
    vi.mocked(Http.getAsText).mockResolvedValue('{"libraries":[]}');
    vi.mocked(isGloballyTimedOut).mockReturnValue(false);
  });

  const runTask = async (overrides: Record<string, unknown> = {}, context = makeContext()) => {
    const urls: string[] = [];
    await makePageTask(makeConfig(overrides)).call(context, PAGE_URL, 0, urls);
    return { urls, context };
  };

  it('skips the page and reports an error when globally timed out', async () => {
    vi.mocked(isGloballyTimedOut).mockReturnValue(true);
    await runTask();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'global timeout reached, skipping page' })
    );
    expect(builder.merge).toHaveBeenCalled();
    expect(runPageAttempt).not.toHaveBeenCalled();
  });

  it('runs a single attempt and merges results when the page passes', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue(PASSED);
    await runTask();
    expect(runPageAttempt).toHaveBeenCalledOnce();
    expect(builder.merge).toHaveBeenCalledWith(PAGE_URL, HAPPY_RESULTS, { pageId: 1, type: 'qunit' });
  });

  it('merges results that carry no duration', async () => {
    const noDuration = {
      summary: { passed: 1, failed: 0, tests: 1 },
      tests: []
    } as unknown as CommonTestReport['results'];
    vi.mocked(runPageAttempt).mockResolvedValue({
      status: 'passed',
      results: noDuration,
      merge: { pageId: 1, type: 'qunit' }
    });
    await runTask();
    expect(builder.merge).toHaveBeenCalledWith(PAGE_URL, noDuration, { pageId: 1, type: 'qunit' });
  });

  it('runs a single attempt when retry is zero even if the page fails', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue(FAILED_WITH_RESULTS);
    await runTask();
    expect(runPageAttempt).toHaveBeenCalledOnce();
  });

  it('merges the failing results exactly once when retry is zero', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue(FAILED_WITH_RESULTS);
    await runTask();
    expect(builder.merge).toHaveBeenCalledOnce();
    expect(builder.merge).toHaveBeenCalledWith(PAGE_URL, FAILED_RESULTS, { pageId: 1, type: 'qunit' });
  });

  it('reports an infra failure exactly once when retries are exhausted', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue(FAILED_INFRA);
    await runTask({ retry: 2 });
    expect(runPageAttempt).toHaveBeenCalledTimes(3);
    const reportCalls = builder.merge.mock.calls.filter(
      ([, result]) => (result as CommonTestReport['results']).summary.failed === 1
    );
    expect(reportCalls).toHaveLength(1);
  });

  it('retries a failing page then merges once when it passes on the second attempt', async () => {
    vi.mocked(runPageAttempt).mockResolvedValueOnce(FAILED_INFRA).mockResolvedValueOnce(PASSED);
    await runTask({ retry: 2 });
    expect(runPageAttempt).toHaveBeenCalledTimes(2);
    expect(builder.merge).toHaveBeenCalledOnce();
    expect(builder.merge).toHaveBeenCalledWith(PAGE_URL, HAPPY_RESULTS, { pageId: 1, type: 'qunit' });
  });

  it('marks tests flaky with the retry count when a page passes after failing', async () => {
    const results = {
      summary: { passed: 2, failed: 0, tests: 2, duration: 1 },
      tests: [
        { name: 't1', status: 'passed', duration: 1 },
        { name: 't2', status: 'passed', duration: 1 }
      ]
    } as unknown as CommonTestReport['results'];
    const passedWithTests: AttemptOutcome = { status: 'passed', results, merge: { pageId: 1, type: 'qunit' } };
    vi.mocked(runPageAttempt).mockResolvedValueOnce(FAILED_INFRA).mockResolvedValueOnce(passedWithTests);
    await runTask({ retry: 2 });
    expect(results.tests.every((test) => test.flaky === true && test.retries === 1)).toBe(true);
  });

  it('records the flaky count in the summary when a page passes after failing', async () => {
    const results = {
      summary: { passed: 2, failed: 0, tests: 2, duration: 1 },
      tests: [
        { name: 't1', status: 'passed', duration: 1 },
        { name: 't2', status: 'passed', duration: 1 }
      ]
    } as unknown as CommonTestReport['results'];
    const passedWithTests: AttemptOutcome = { status: 'passed', results, merge: { pageId: 1, type: 'qunit' } };
    vi.mocked(runPageAttempt).mockResolvedValueOnce(FAILED_INFRA).mockResolvedValueOnce(passedWithTests);
    await runTask({ retry: 2 });
    expect(builder.recordFlaky).toHaveBeenCalledWith(2);
  });

  it('does not record flaky when a page passes on the first attempt', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue(PASSED);
    await runTask({ retry: 2 });
    expect(builder.recordFlaky).not.toHaveBeenCalled();
  });

  it('attaches retryAttempts from the failed attempt matched by test name', async () => {
    const failedResults = {
      summary: { passed: 1, failed: 1, tests: 2, duration: 5 },
      tests: [
        { name: 't1', status: 'failed', duration: 5, message: 'boom', trace: 'at x' },
        { name: 't2', status: 'passed', duration: 2 }
      ]
    } as unknown as CommonTestReport['results'];
    const passedResults = {
      summary: { passed: 2, failed: 0, tests: 2, duration: 3 },
      tests: [
        { name: 't1', status: 'passed', duration: 3 },
        { name: 't2', status: 'passed', duration: 2 }
      ]
    } as unknown as CommonTestReport['results'];
    const failedOutcome: AttemptOutcome = {
      status: 'failed',
      message: 'test failure',
      crashed: false,
      results: failedResults,
      merge: { pageId: 1, type: 'qunit' }
    };
    const passedOutcome: AttemptOutcome = {
      status: 'passed',
      results: passedResults,
      merge: { pageId: 2, type: 'qunit' }
    };
    vi.mocked(runPageAttempt).mockResolvedValueOnce(failedOutcome).mockResolvedValueOnce(passedOutcome);
    await runTask({ retry: 1 });
    const t1 = passedResults.tests.find((test) => test.name === 't1')!;
    expect(t1.retryAttempts).toStrictEqual([
      { attempt: 1, status: 'failed', duration: 5, message: 'boom', trace: 'at x' }
    ]);
  });

  it('marks only the test that failed in a recorded prior attempt as flaky', async () => {
    const failedResults = {
      summary: { passed: 2, failed: 1, tests: 3, duration: 5 },
      tests: [
        { name: 'before', status: 'passed', duration: 1 },
        { name: 'flaky', status: 'failed', duration: 5, message: 'boom' },
        { name: 'after', status: 'passed', duration: 1 }
      ]
    } as unknown as CommonTestReport['results'];
    const passedResults = {
      summary: { passed: 3, failed: 0, tests: 3, duration: 3 },
      tests: [
        { name: 'before', status: 'passed', duration: 1 },
        { name: 'flaky', status: 'passed', duration: 3 },
        { name: 'after', status: 'passed', duration: 1 }
      ]
    } as unknown as CommonTestReport['results'];
    const failedOutcome: AttemptOutcome = {
      status: 'failed',
      message: 'test failure',
      crashed: false,
      results: failedResults,
      merge: { pageId: 1, type: 'qunit' }
    };
    const passedOutcome: AttemptOutcome = {
      status: 'passed',
      results: passedResults,
      merge: { pageId: 2, type: 'qunit' }
    };
    vi.mocked(runPageAttempt).mockResolvedValueOnce(failedOutcome).mockResolvedValueOnce(passedOutcome);
    await runTask({ retry: 1 });
    expect(passedResults.tests.map((test) => Boolean(test.flaky))).toStrictEqual([false, true, false]);
    expect(builder.recordFlaky).toHaveBeenCalledWith(1);
  });

  it('omits retryAttempts for a test absent from the failed attempt', async () => {
    const failedResults = {
      summary: { passed: 0, failed: 1, tests: 1, duration: 5 },
      tests: [{ name: 't1', status: 'failed', duration: 5 }]
    } as unknown as CommonTestReport['results'];
    const passedResults = {
      summary: { passed: 2, failed: 0, tests: 2, duration: 3 },
      tests: [
        { name: 't1', status: 'passed', duration: 3 },
        { name: 't2', status: 'passed', duration: 2 }
      ]
    } as unknown as CommonTestReport['results'];
    const failedOutcome: AttemptOutcome = {
      status: 'failed',
      message: 'test failure',
      crashed: false,
      results: failedResults,
      merge: { pageId: 1, type: 'qunit' }
    };
    const passedOutcome: AttemptOutcome = {
      status: 'passed',
      results: passedResults,
      merge: { pageId: 2, type: 'qunit' }
    };
    vi.mocked(runPageAttempt).mockResolvedValueOnce(failedOutcome).mockResolvedValueOnce(passedOutcome);
    await runTask({ retry: 1 });
    const t2 = passedResults.tests.find((test) => test.name === 't2')!;
    expect(t2.retryAttempts).toBeUndefined();
  });

  it('does not attach retryAttempts when the prior attempt produced no results', async () => {
    const passedResults = {
      summary: { passed: 1, failed: 0, tests: 1, duration: 3 },
      tests: [{ name: 't1', status: 'passed', duration: 3 }]
    } as unknown as CommonTestReport['results'];
    const passedOutcome: AttemptOutcome = {
      status: 'passed',
      results: passedResults,
      merge: { pageId: 2, type: 'qunit' }
    };
    vi.mocked(runPageAttempt).mockResolvedValueOnce(FAILED_INFRA).mockResolvedValueOnce(passedOutcome);
    await runTask({ retry: 1 });
    const t1 = passedResults.tests.find((test) => test.name === 't1')!;
    expect(t1.retryAttempts).toBeUndefined();
    expect(t1.retries).toStrictEqual(1);
  });

  it('logs a retry message before re-attempting', async () => {
    vi.mocked(runPageAttempt).mockResolvedValueOnce(FAILED_INFRA).mockResolvedValueOnce(PASSED);
    await runTask({ retry: 1 });
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ message: 'retrying page (attempt 1/2)' }));
  });

  it('removes the discarded attempt coverage before retrying', async () => {
    const failedWithPageId: AttemptOutcome = {
      status: 'failed',
      message: 'test failure',
      crashed: false,
      results: FAILED_RESULTS,
      merge: { pageId: 7, type: 'qunit' }
    };
    vi.mocked(runPageAttempt).mockResolvedValueOnce(failedWithPageId).mockResolvedValueOnce(PASSED);
    await runTask({ retry: 1 });
    expect(removeCollected).toHaveBeenCalledWith(expect.anything(), 7);
  });

  it('relaunches the browser before retrying a crashed attempt', async () => {
    const crashedOutcome: AttemptOutcome = {
      status: 'failed',
      message: 'The browser crashed',
      crashed: true,
      reportMessage: 'The browser crashed'
    };
    vi.mocked(runPageAttempt).mockResolvedValueOnce(crashedOutcome).mockResolvedValueOnce(PASSED);
    await runTask({ retry: 1 });
    expect(ensureBrowserAfterCrash).toHaveBeenCalledOnce();
  });

  it('does not relaunch the browser when a non-crash failure is retried', async () => {
    vi.mocked(runPageAttempt).mockResolvedValueOnce(FAILED_INFRA).mockResolvedValueOnce(PASSED);
    await runTask({ retry: 1 });
    expect(ensureBrowserAfterCrash).not.toHaveBeenCalled();
  });

  it('stops retrying when the global timeout is reached between attempts', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue(FAILED_INFRA);
    vi.mocked(isGloballyTimedOut).mockReturnValueOnce(false).mockReturnValueOnce(true);
    await runTask({ retry: 3 });
    expect(runPageAttempt).toHaveBeenCalledOnce();
  });

  it('stops retrying when a shutdown has been requested', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue(FAILED_INFRA);
    const context = { stop: vi.fn(), stopRequested: true };
    await runTask({ retry: 3 }, context);
    expect(runPageAttempt).toHaveBeenCalledOnce();
  });

  it('does not merge when the attempt is a suite', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue({ status: 'suite' });
    await runTask();
    expect(builder.merge).not.toHaveBeenCalled();
  });

  it('merges the real results and reports the error when a page fails with an uncaught error', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue({
      status: 'failed',
      message: 'uncaught error',
      crashed: false,
      results: HAPPY_RESULTS,
      merge: { pageId: 1, type: 'qunit' },
      reportMessage: 'Uncaught error(s): 1 (first: Error: boom)',
      error: { name: 'Error', message: 'boom' }
    });
    await runTask();
    expect(builder.merge).toHaveBeenCalledWith(PAGE_URL, HAPPY_RESULTS, { pageId: 1, type: 'qunit' });
    const reportCall = builder.merge.mock.calls.find(([, result]) =>
      (result as CommonTestReport['results']).tests.some((t) => t.message?.includes('Error: boom'))
    );
    expect(reportCall).toBeDefined();
  });

  it('logs the UI5 version once per origin across pages', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue(PASSED);
    vi.mocked(Http.getAsText).mockResolvedValue(
      JSON.stringify({ libraries: [{ name: 'sap.ui.core', version: '1.120.0' }] })
    );
    const task = makePageTask(makeConfig());
    const context = makeContext();
    await task.call(context, PAGE_URL, 0, []);
    await task.call(context, PAGE_URL, 1, []);
    const versionLogs = vi
      .mocked(logger.info)
      .mock.calls.filter(([attributes]) => (attributes as { message: string }).message.startsWith('UI5 version'));
    expect(versionLogs).toHaveLength(1);
  });

  it('continues when the UI5 version probe fails', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue(PASSED);
    vi.mocked(Http.getAsText).mockRejectedValue(new Error('no version'));
    await runTask();
    expect(builder.merge).toHaveBeenCalledWith(PAGE_URL, HAPPY_RESULTS, { pageId: 1, type: 'qunit' });
  });

  it('resolves the Exit async task stop after the task completes', async () => {
    vi.mocked(runPageAttempt).mockResolvedValue(PASSED);
    await runTask();
    await expect(__lastRegisteredExitAsyncTask.stop()).resolves.toBeUndefined();
  });

  it('calls context.stop with ExitShutdownError when the exit task is stopped mid-run', async () => {
    const { promise: attemptBlocker, resolve: releaseAttempt } = Promise.withResolvers<AttemptOutcome>();
    vi.mocked(runPageAttempt).mockReturnValue(attemptBlocker);
    const context = makeContext();
    const taskPromise = makePageTask(makeConfig()).call(context, PAGE_URL, 0, []);
    await Promise.resolve();
    await Promise.resolve();
    void __lastRegisteredExitAsyncTask.stop();
    expect(context.stop).toHaveBeenCalledWith(expect.any(ExitShutdownError));
    releaseAttempt(PASSED);
    await taskPromise;
  });
});
