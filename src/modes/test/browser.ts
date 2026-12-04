import { BrowserFactory, getDescriptor, isDriver } from '../../browsers/factory.js';
import type { BrowserCapabilities, BrowserSettings, IBrowser } from '../../browsers/IBrowser.js';
import { isBrowserIsolation } from '../../browsers/IBrowser.js';
import type { Configuration } from '../../configuration/Configuration.js';
import { Exit, logger } from '../../platform/index.js';

let _browser: IBrowser;
let _capabilities: BrowserCapabilities;

export const setupBrowser = async (configuration: Configuration): Promise<BrowserCapabilities> => {
  const { driver } = configuration;
  if (!isDriver(driver)) {
    return logger.fatal({ source: 'job', message: `Unknown driver: ${driver}` });
  }
  _browser = await BrowserFactory.build(configuration, driver);
  const { debugKeepBrowserOpen, browserVisible, browserViewportWidth, browserViewportHeight, browserDevice } =
    configuration;
  const settings: BrowserSettings = {
    visible: browserVisible || debugKeepBrowserOpen,
    viewport: {
      width: browserViewportWidth,
      height: browserViewportHeight
    },
    device: browserDevice,
    browser: configuration.browser ?? getDescriptor(driver).defaultBrowser,
    isolation: isBrowserIsolation(configuration.isolation) ? configuration.isolation : undefined,
    httpProxy: configuration.httpProxy,
    options: configuration.browserOptions,
    basicAuthentication:
      configuration.browserBasicAuthUsername === undefined || configuration.browserBasicAuthPassword === undefined
        ? undefined
        : { username: configuration.browserBasicAuthUsername, password: configuration.browserBasicAuthPassword }
  };
  try {
    _capabilities = await _browser.setup(settings);
  } catch (error) {
    logger.fatal({ source: 'job', message: 'unable to setup browser', error });
  }
  if (debugKeepBrowserOpen) {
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
  }
  return _capabilities;
};

export const getBrowser = (): IBrowser => _browser;

export const getBrowserCapabilities = (): BrowserCapabilities => _capabilities;
