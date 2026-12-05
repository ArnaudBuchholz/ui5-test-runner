import type { IParallelizeContext } from '../../utils/shared/parallelize.js';
import { Http, logger } from '../../platform/index.js';
import { Exit, ExitShutdownError } from '../../platform/Exit.js';
import { getReportBuilder } from './report.js';
import { ensureBrowserAfterCrash, getBrowserGeneration } from './browser.js';
import { createEmptyTestResults } from '../../types/CommonTestReportFormat.js';
import type { CommonTestReport } from '../../types/CommonTestReportFormat.js';
import type { IError } from '../../types/IError.js';
import type { Configuration } from '../../configuration/Configuration.js';
import { makeScreenshotHandlers } from './screenshot.js';
import { isGloballyTimedOut } from '../../utils/node/timeout.js';
import { removeCollected } from './coverage/index.js';
import { runPageAttempt } from './runPageAttempt.js';
import type { AttemptOutcome, MergeMetadata } from './attemptOutcome.js';

type TestResults = CommonTestReport['results'];

export const reportError = (url: string, message: string, error?: IError) => {
  const result = createEmptyTestResults();
  result.summary.tests = 1;
  result.summary.failed = 1;
  result.tests.push({
    name: url,
    status: 'failed',
    message: `${message}, check the logs`,
    trace: error?.stack,
    duration: 0
  });
  getReportBuilder().merge(url, result);
};

const mergeTestResults = (url: string, testResults: TestResults, { pageId, type }: MergeMetadata) => {
  const { passed, failed, tests, duration } = testResults.summary;
  const durationString = duration === undefined ? '' : ` (${duration}ms)`;
  logger.debug({
    source: 'page',
    message: `test results: passed=${passed} failed=${failed} tests=${tests}${durationString}`,
    pageId,
    data: { results: testResults }
  });
  getReportBuilder().merge(url, testResults, { pageId, type });
};

type CTRFTest = TestResults['tests'][number];
type RetryAttempt = NonNullable<CTRFTest['retryAttempts']>[number];
type PriorAttempt = { attempt: number; results: TestResults };

const toRetryAttempt = (attempt: number, test: CTRFTest): RetryAttempt => ({
  attempt,
  status: test.status,
  duration: test.duration,
  ...(test.message !== undefined && { message: test.message }),
  ...(test.trace !== undefined && { trace: test.trace }),
  ...(test.line !== undefined && { line: test.line }),
  ...(test.snippet !== undefined && { snippet: test.snippet })
});

const buildRetryAttempts = (testName: string, priorAttempts: PriorAttempt[]): RetryAttempt[] => {
  const attempts: RetryAttempt[] = [];
  for (const { attempt, results } of priorAttempts) {
    const priorTest = results.tests.find((test) => test.name === testName);
    if (priorTest !== undefined) {
      attempts.push(toRetryAttempt(attempt, priorTest));
    }
  }
  return attempts;
};

const markFlaky = (results: TestResults, attempt: number, priorAttempts: PriorAttempt[]): number => {
  const priorCount = attempt - 1; // total earlier attempts, including infra failures with no per-test results
  let flakyCount = 0;
  for (const test of results.tests) {
    const retryAttempts = buildRetryAttempts(test.name, priorAttempts);
    // A test is flaky only if an earlier attempt did NOT pass it: either a prior attempt
    // recorded it as non-passed, or some earlier attempt produced no record for it at all
    // (an infra failure — timeout/crash/fetch — where the test could not run, or a prior
    // run that simply did not include this test). A test that was recorded as passed in
    // every earlier attempt is not flaky, even if it shares a page with a flaky test.
    const isRecordedAPriorFailure = retryAttempts.some((retryAttempt) => retryAttempt.status !== 'passed');
    const isMissingFromAnEarlierAttempt = retryAttempts.length < priorCount;
    if (!isRecordedAPriorFailure && !isMissingFromAnEarlierAttempt) {
      continue;
    }
    test.flaky = true;
    test.retries = priorCount;
    if (retryAttempts.length > 0) {
      test.retryAttempts = retryAttempts;
    }
    ++flakyCount;
  }
  return flakyCount;
};

const finalizePageOutcome = (
  url: string,
  outcome: AttemptOutcome,
  attempt: number,
  priorAttempts: PriorAttempt[]
): void => {
  if (outcome.status === 'suite') {
    return;
  }
  if (outcome.results && outcome.merge) {
    const flakyCount =
      outcome.status === 'passed' && attempt > 1 ? markFlaky(outcome.results, attempt, priorAttempts) : 0;
    mergeTestResults(url, outcome.results, outcome.merge);
    if (flakyCount > 0) {
      getReportBuilder().recordFlaky(flakyCount);
    }
  }
  if (outcome.status === 'failed' && outcome.reportMessage) {
    reportError(url, outcome.reportMessage, outcome.error);
  }
};

export const makePageTask = (configuration: Configuration) => {
  const { handlePendingScreenshot, handleFailureScreenshot } = makeScreenshotHandlers(configuration);
  const ui5VersionByOrigin = new Map<string, string>();

  const logUi5VersionOnce = async (probeUrl: string) => {
    const origin = new URL(probeUrl).origin;
    if (ui5VersionByOrigin.has(origin)) {
      return;
    }
    ui5VersionByOrigin.set(origin, ''); // marks origin as seen before the async call, preventing concurrent retries
    const versionUrl = new URL('/resources/sap-ui-version.json', probeUrl).href;
    try {
      const ui5Version = JSON.parse(await Http.getAsText(versionUrl)) as {
        libraries: { name: string; version: string }[];
      };
      const { version: coreVersion } = ui5Version.libraries.find(({ name }) => name === 'sap.ui.core') ?? {
        version: 'unknown'
      };
      ui5VersionByOrigin.set(origin, coreVersion);
      logger.info({ source: 'job', message: `UI5 version ${coreVersion} (from ${origin})` });
    } catch {
      // origin already flagged above — no retry will occur
    }
  };

  return async function (this: IParallelizeContext, url: string, _index: number, urls: string[]) {
    const startTime = getReportBuilder().report.results.summary.start;
    if (isGloballyTimedOut(configuration.globalTimeout, startTime)) {
      logger.warn({ source: 'job', message: 'global timeout reached, skipping page', data: { url } });
      reportError(url, 'Global timeout reached');
      return;
    }

    await logUi5VersionOnce(url);

    const { promise: taskStopped, resolve: setTaskAsStopped } = Promise.withResolvers<void>();
    const stopController = new AbortController();
    using _ = Exit.registerAsyncTask({
      name: url,
      stop: async () => {
        stopController.abort();
        try {
          this.stop(new ExitShutdownError()); // throws
        } catch {
          // ignore
        } finally {
          await taskStopped;
        }
      }
    });

    try {
      const maxAttempts = 1 + configuration.retry;
      let attempt = 0;
      let outcome: AttemptOutcome;
      const priorAttempts: PriorAttempt[] = [];
      for (;;) {
        ++attempt;
        const generation = getBrowserGeneration();
        outcome = await runPageAttempt.call(this, {
          configuration,
          url,
          urls,
          startTime,
          retryAttempt: attempt - 1,
          stopSignal: stopController.signal,
          handlePendingScreenshot,
          handleFailureScreenshot
        });
        if (
          outcome.status !== 'failed' ||
          attempt >= maxAttempts ||
          this.stopRequested ||
          isGloballyTimedOut(configuration.globalTimeout, startTime)
        ) {
          break;
        }
        if (outcome.results) {
          priorAttempts.push({ attempt, results: outcome.results });
        }
        if (outcome.merge) {
          await removeCollected(configuration, outcome.merge.pageId);
        }
        if (outcome.crashed) {
          await ensureBrowserAfterCrash(configuration, generation);
        }
        logger.warn({
          source: 'job',
          message: `retrying page (attempt ${attempt}/${maxAttempts})`,
          data: { url }
        });
      }
      finalizePageOutcome(url, outcome, attempt, priorAttempts);
    } finally {
      setTaskAsStopped();
    }
  };
};
