import { BrowserFactory, getDescriptor, isDriver } from '../../browsers/factory.js';
import type { BrowserCapabilities, BrowserSettings, IBrowser } from '../../browsers/IBrowser.js';
import { isBrowserIsolation } from '../../browsers/IBrowser.js';
import type { Configuration } from '../../configuration/Configuration.js';
import type { Driver } from '../../browsers/factory.js';
import { Exit, logger } from '../../platform/index.js';

let _browser: IBrowser;
let _capabilities: BrowserCapabilities;
let _driver: Driver;
let _generation = 0;
let _relaunch: Promise<void> | undefined;

const buildSettings = (configuration: Configuration, driver: Driver): BrowserSettings => {
  const { debugKeepBrowserOpen, browserVisible, browserViewportWidth, browserViewportHeight, browserDevice } =
    configuration;
  return {
    visible: browserVisible || debugKeepBrowserOpen,
    viewport: {
      width: browserViewportWidth,
      height: browserViewportHeight
    },
    device: browserDevice,
    browser: configuration.browser ?? getDescriptor(driver).defaultBrowser,
    isolation: isBrowserIsolation(configuration.isolation) ? configuration.isolation : undefined,
    options: configuration.browserOptions,
    basicAuthentication:
      configuration.browserBasicAuthUsername === undefined || configuration.browserBasicAuthPassword === undefined
        ? undefined
        : { username: configuration.browserBasicAuthUsername, password: configuration.browserBasicAuthPassword }
  };
};

const applyDebugKeepBrowserOpen = (): void => {
  // eslint-disable-next-line @typescript-eslint/unbound-method -- Called with .call(browser,...)
  const { newWindow } = _browser;
  _browser.newWindow = async (settings) => {
    const window = await newWindow.call(_browser, settings);
    window.close = async () => {};
    return window;
  };
  const { promise, resolve } = Promise.withResolvers<void>();
  Exit.registerAsyncTask({
    name: 'debugKeepBrowserOpen',
    stop: () => resolve()
  });
  _browser.shutdown = () => {
    logger.warn({ source: 'job', message: 'browser will remain open, use CTRL+C to end command' });
    return promise;
  };
};

const launch = async (configuration: Configuration, driver: Driver): Promise<void> => {
  _driver = driver;
  ++_generation;
  _browser = await BrowserFactory.build(configuration, driver);
  const settings = buildSettings(configuration, driver);
  try {
    _capabilities = await _browser.setup(settings);
  } catch (error) {
    logger.fatal({ source: 'job', message: 'unable to setup browser', error });
  }
  if (configuration.debugKeepBrowserOpen) {
    applyDebugKeepBrowserOpen();
  }
};

export const setupBrowser = async (configuration: Configuration): Promise<BrowserCapabilities> => {
  const { driver } = configuration;
  if (!isDriver(driver)) {
    return logger.fatal({ source: 'job', message: `Unknown driver: ${driver}` });
  }
  await launch(configuration, driver);
  return _capabilities;
};

export const getBrowserGeneration = (): number => _generation;

export const ensureBrowserAfterCrash = async (
  configuration: Configuration,
  crashedGeneration: number
): Promise<void> => {
  if (configuration.debugKeepBrowserOpen) {
    return;
  }
  if (_relaunch !== undefined) {
    await _relaunch;
    return;
  }
  if (crashedGeneration !== _generation) {
    return;
  }
  _relaunch = (async () => {
    logger.warn({ source: 'job', message: 'browser crashed, relaunching' });
    await _browser.shutdown();
    await launch(configuration, _driver);
  })();
  try {
    await _relaunch;
  } finally {
    _relaunch = undefined;
  }
};

export const getBrowser = (): IBrowser => _browser;

export const getBrowserCapabilities = (): BrowserCapabilities => _capabilities;
