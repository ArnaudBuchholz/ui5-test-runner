import type { IParallelizeContext } from '../../utils/shared/parallelize.js';
import { assert, Http, logger, Process } from '../../platform/index.js';
import { getAgentSource } from './agent.js';
import { getBrowser } from './browser.js';
import type { AgentState } from '../../types/AgentState.js';
import type { CommonTestReport } from '../../types/CommonTestReportFormat.js';
import type { IWindow } from '../../browsers/IBrowser.js';
import { getBrowserConfigScript } from './browserConfig.js';
import type { IError } from '../../types/IError.js';
import { collect as collectCoverage } from './coverage/index.js';
import type { Configuration } from '../../configuration/Configuration.js';
import type { PageContext } from './PageContext.js';
import { getEffectiveTimeout } from '../../utils/node/timeout.js';
import type { AttemptOutcome } from './attemptOutcome.js';

type TestResults = CommonTestReport['results'];

type PendingScreenshotHandler = (page: IWindow, agentState: AgentState, pageId: number) => Promise<void>;
type FailureScreenshotHandler = (page: IWindow, pageId: number, testResults: TestResults) => Promise<void>;

const getPageTimeout = (configuration: Configuration, startTime: number): number =>
  getEffectiveTimeout(configuration.pageTimeout, configuration.globalTimeout, startTime);

let lastPageId = 0;

export const agentStateMessage = (agentState: AgentState): string => {
  if (agentState.type === 'suite') return 'agent state: suite done';
  if (agentState.type === 'QUnit') {
    const kind = agentState.isOpa ? 'OPA' : 'QUnit';
    const progress = `${agentState.executed}/${agentState.total}`;
    return agentState.done ? `agent state: ${kind} done ${progress}` : `agent state: ${kind} ${progress}`;
  }
  return agentState.type === 'unknown' ? 'agent state: unknown' : 'agent state: loading';
};

const reportQunitProgress = (
  context: PageContext,
  agentState: Extract<AgentState, { type: 'QUnit' }>,
  isScreenshotEnabled: boolean
) => {
  if (!isScreenshotEnabled && agentState.isOpa) {
    context.loopDelay = 1000; // No need to stress out, they are slower
  }
  if (agentState.total <= 0) {
    return;
  }
  const { executed, total, errors } = agentState;
  if (executed === context.lastExecuted && total === context.lastTotal) {
    return;
  }
  const type = agentState.isOpa ? 'opa' : 'qunit';
  context.lastExecuted = executed;
  context.lastTotal = total;
  context.errors = errors;
  context.type = type;
  logger.info({
    source: 'progress',
    message: context.url,
    pageId: context.pageId,
    data: { max: agentState.total, value: agentState.executed, type, errors }
  });
};

type ErrorLogEntry = { logMethod: 'warn' | 'error'; message: string };

const classifyUncaughtError = (error: IError & { event: string }, configuration: Configuration): ErrorLogEntry => {
  if (
    error.message === 'Called start() outside of a test context too many times' &&
    (error.stack?.includes('/sap/ui/thirdparty/qunit-2.js') || error.stack?.includes('/sap/ui/thirdparty/qunit.js'))
  ) {
    return { logMethod: 'warn', message: 'uncaught error (expected)' };
  }
  if (error.event === 'unhandledrejection' && configuration.ignoreUnhandledRejections) {
    return { logMethod: 'warn', message: 'unhandled rejection (ignored)' };
  }
  if (error.event === 'error' && configuration.ignoreUncaughtErrors) {
    return { logMethod: 'warn', message: 'uncaught error (ignored)' };
  }
  return { logMethod: 'error', message: 'uncaught error' };
};

const shouldUncaughtErrorsFail = (context: PageContext, errors: IError[], configuration: Configuration): boolean => {
  const { lastUncaughtErrorsCount, pageId } = context;
  let errorsCount = 0;
  let firstError: IError | undefined;
  if (lastUncaughtErrorsCount < errors.length) {
    let index = lastUncaughtErrorsCount;
    context.lastUncaughtErrorsCount = errors.length;
    for (; index < errors.length; ++index) {
      const error = errors[index]!;
      const { logMethod, message } = classifyUncaughtError(error as IError & { event: string }, configuration);
      logger[logMethod]({
        source: 'page',
        message,
        pageId,
        error
      });
      if (logMethod !== 'error') {
        continue;
      }

      if (firstError === undefined) {
        firstError = error;
      }
      ++errorsCount;
    }
  }
  if (errorsCount !== 0) {
    const errorDetail = `${firstError!.name}: ${firstError!.message}`;
    context.hasFailed = true;
    context.failureMessage = `Uncaught error(s): ${errorsCount} (first: ${errorDetail})`;
    context.failureError = firstError;
    return true;
  }
  return false;
};

const shouldStopBasedOnAgentState = (
  context: PageContext,
  isScreenshotEnabled: boolean,
  agentState: AgentState,
  configuration: Configuration
): boolean => {
  logger.debug({
    source: 'page',
    message: agentStateMessage(agentState),
    data: { state: agentState },
    pageId: context.pageId
  });
  if (agentState.done) {
    if (agentState.type === 'suite') {
      const resolvedPages = agentState.pages.map((page) => new URL(page, context.url).href);
      for (const pageUrl of resolvedPages) {
        context.urls.push(pageUrl);
      }
      context.isSuite = true;
      logger.debug({
        source: 'page',
        message: `suite: dispatching ${resolvedPages.length} pages`,
        pageId: context.pageId,
        data: { pages: resolvedPages }
      });
    } else if (agentState.type === 'unknown') {
      logger.error({
        source: 'page',
        message: 'unable to detect page type',
        pageId: context.pageId,
        data: { state: agentState }
      });
      assert(false, 'unable to detect page type');
    } else {
      assert(agentState.type === 'QUnit', 'unexpected agent state');
      reportQunitProgress(context, agentState, isScreenshotEnabled);
    }
    return true;
  }
  if (agentState.type === 'QUnit') {
    reportQunitProgress(context, agentState, isScreenshotEnabled);
    if (agentState.uncaughtErrors?.length) {
      return shouldUncaughtErrorsFail(context, agentState.uncaughtErrors, configuration);
    }
  }
  return false;
};

const tryToFetchThePageFirst = async (url: string, configuration: Configuration): Promise<void> => {
  const headers: Record<string, string> = {};
  const { browserBasicAuthUsername, browserBasicAuthPassword } = configuration;
  if (browserBasicAuthUsername !== undefined && browserBasicAuthPassword !== undefined) {
    const credentials = Buffer.from(`${browserBasicAuthUsername}:${browserBasicAuthPassword.reveal()}`).toString(
      'base64'
    );
    headers['Authorization'] = `Basic ${credentials}`;
  }
  const response = await Http.fetch(url, { headers });
  if (!response.ok) {
    throw new Error(`Unexpected status code ${response.status}`);
  }
};

const runPollingLoop = async (
  context: PageContext,
  handlePendingScreenshot: PendingScreenshotHandler | false,
  signal: AbortSignal,
  configuration: Configuration
): Promise<void> => {
  while (!signal.aborted) {
    try {
      await Process.sleep(context.loopDelay);
      const agentState = (await context.page.eval("window['ui5-test-runner'].state")) as AgentState;
      if (handlePendingScreenshot) {
        await handlePendingScreenshot(context.page, agentState, context.pageId);
      }
      if (shouldStopBasedOnAgentState(context, handlePendingScreenshot !== false, agentState, configuration)) {
        break;
      }
    } catch (error) {
      logger.error({ source: 'page', message: 'an error occurred', error, pageId: context.pageId, data: {} });
      break;
    }
  }
};

const classifyResults = (context: PageContext, testResults: TestResults, hasTimedOut: boolean): AttemptOutcome => {
  if (context.isSuite) {
    return { status: 'suite' };
  }
  const merge = { pageId: context.pageId, type: context.type };
  if (hasTimedOut) {
    return {
      status: 'failed',
      message: 'page timed out',
      crashed: false,
      results: testResults,
      merge,
      reportMessage: 'page timed out'
    };
  }
  if (context.hasFailed) {
    return {
      status: 'failed',
      message: 'uncaught error',
      crashed: false,
      results: testResults,
      merge,
      reportMessage: context.failureMessage,
      error: context.failureError
    };
  }
  if (testResults.summary.failed > 0) {
    return { status: 'failed', message: 'test failure', crashed: false, results: testResults, merge };
  }
  return { status: 'passed', results: testResults, merge };
};

export type AttemptParameters = {
  configuration: Configuration;
  url: string;
  urls: string[];
  startTime: number;
  retryAttempt: number;
  stopSignal: AbortSignal;
  handlePendingScreenshot: PendingScreenshotHandler;
  handleFailureScreenshot: FailureScreenshotHandler;
};

export const runPageAttempt = async function (
  this: IParallelizeContext,
  {
    configuration,
    url,
    urls,
    startTime,
    retryAttempt,
    stopSignal,
    handlePendingScreenshot,
    handleFailureScreenshot
  }: AttemptParameters
): Promise<AttemptOutcome> {
  const { screenshot } = configuration;
  const pageId = ++lastPageId;
  logger.debug({ source: 'page', message: 'new page task', pageId, data: { url } });
  logger.info({
    source: 'progress',
    message: url,
    pageId,
    data: { max: 0, value: 1, type: 'unknown', errors: 0 }
  });

  try {
    await tryToFetchThePageFirst(url, configuration);
  } catch (error) {
    logger.info({
      source: 'progress',
      message: url,
      pageId,
      data: { max: 0, value: 1, type: 'unknown', errors: 1, remove: true }
    });
    logger.error({ source: 'page', message: 'an error occurred while fetching the URL', error, pageId, data: {} });
    return {
      status: 'failed',
      message: 'An error occurred while fetching the URL',
      crashed: false,
      reportMessage: 'An error occurred while fetching the URL'
    };
  }

  let page: IWindow | undefined;
  let context: PageContext | undefined;
  try {
    const pageTimeoutMs = getPageTimeout(configuration, startTime);
    const agentSource = await getAgentSource();
    const browserConfig = getBrowserConfigScript(pageId, retryAttempt);
    const scripts = [browserConfig, agentSource];
    const browser = getBrowser();
    page = await browser.newWindow({ pageId, scripts, url });
    context = {
      pageId,
      urls,
      url,
      page,
      loopDelay: 250, // default
      type: 'unknown',
      lastExecuted: 0,
      errors: 0,
      lastTotal: 0,
      isSuite: false,
      hasFailed: false,
      lastUncaughtErrorsCount: 0
    };
    const pageTimeoutController = new AbortController();
    let pageTimeoutHandle: ReturnType<typeof setTimeout> | undefined;
    if (pageTimeoutMs > 0) {
      pageTimeoutHandle = setTimeout(() => {
        logger.warn({ source: 'page', message: 'page timed out', pageId, data: { url } });
        pageTimeoutController.abort();
      }, pageTimeoutMs);
    }
    try {
      await runPollingLoop(
        context,
        !!screenshot && handlePendingScreenshot,
        AbortSignal.any([pageTimeoutController.signal, stopSignal, ...(page.crashed ? [page.crashed] : [])]),
        configuration
      );
    } finally {
      if (pageTimeoutHandle !== undefined) {
        clearTimeout(pageTimeoutHandle);
      }
    }
    if (page.crashed?.aborted) {
      return { status: 'failed', message: 'The browser crashed', crashed: true, reportMessage: 'The browser crashed' };
    }
    const testResults = (await page.eval("window['ui5-test-runner'].results")) as TestResults;
    await handleFailureScreenshot(page, pageId, testResults);
    await collectCoverage(configuration, context);
    return classifyResults(context, testResults, pageTimeoutController.signal.aborted);
  } catch (error) {
    logger.error({ source: 'page', message: 'unexpected error while running page', error, pageId, data: {} });
    const isCrashed = page?.crashed?.aborted ?? false;
    return {
      status: 'failed',
      message: isCrashed ? 'The browser crashed' : 'An unexpected error occurred',
      crashed: isCrashed,
      reportMessage: isCrashed ? 'The browser crashed' : 'An unexpected error occurred'
    };
  } finally {
    if (context !== undefined) {
      logger.info({
        source: 'progress',
        message: url,
        pageId,
        data: {
          max: context.lastTotal,
          value: context.lastExecuted,
          type: context.type,
          errors: context.errors,
          remove: true
        }
      });
    }
    if (page) {
      try {
        logger.debug({ source: 'page', message: 'closing page', pageId });
        await page.close();
      } catch (error) {
        logger.error({ source: 'page', message: 'page.close failed', error, pageId, data: {} });
      }
    }
  }
};
