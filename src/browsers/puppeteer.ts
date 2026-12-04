import { logger, Process } from '../platform/index.js';
import type { BrowserCapabilities, BrowserDriverDescriptor, BrowserSettings, IBrowser } from './IBrowser.js';
import type { launch as launchFunction, Browser, BrowserContext, Page } from 'puppeteer';
import { Npm } from '../Npm.js';
import type { Configuration } from '../configuration/Configuration.js';
import { handleConsoleMessage } from './consoleMessage.js';
import { handleNetworkResponse } from './networkResponse.js';
import { buildChromeLaunchOptions } from './chromeOptions.js';
import { RecoverableBrowserError } from './RecoverableBrowserError.js';

export const descriptor: BrowserDriverDescriptor = {
  supportedBrowsers: ['chrome', 'firefox'],
  defaultBrowser: 'chrome',
  screenshotFormat: '.png'
};

const firefoxProxyPreferences = (httpProxy: string): Record<string, unknown> => {
  const { hostname, port } = new URL(httpProxy);
  const proxyPort = Number(port || '80');
  return {
    'network.proxy.type': 1,
    'network.proxy.http': hostname,
    'network.proxy.http_port': proxyPort,
    'network.proxy.ssl': hostname,
    'network.proxy.ssl_port': proxyPort
  };
};

export const factory = async (configuration: Configuration, signal: AbortSignal): Promise<IBrowser> => {
  const puppeteer = await Npm.import(configuration, 'puppeteer');
  const launch = (puppeteer as { launch: typeof launchFunction }).launch;
  let browser: Browser | undefined;
  let isFirstWindow = true;
  let basicAuthentication: BrowserSettings['basicAuthentication'];
  let deviceName: BrowserSettings['device'];
  let isolation: BrowserSettings['isolation'];

  const launchAndInstallIfNeeded = async (settings: BrowserSettings): Promise<BrowserCapabilities> => {
    const target = settings.browser ?? 'chrome';
    const arguments_ = [
      settings.viewport ? `--window-size=${settings.viewport.width},${settings.viewport.height}` : '--start-maximized',
      ...(target === 'chrome' && settings.httpProxy !== undefined ? [`--proxy-server=${settings.httpProxy}`] : [])
    ];
    const chromeLaunchOptions = buildChromeLaunchOptions(settings.options, arguments_, target === 'chrome');
    const launchOptions: Parameters<typeof launch>[0] = {
      browser: target as 'chrome' | 'firefox',
      headless: !settings.visible,
      defaultViewport: null,
      handleSIGINT: false,
      signal,
      ...(target === 'firefox' &&
        settings.httpProxy !== undefined && { extraPrefsFirefox: firefoxProxyPreferences(settings.httpProxy) }),
      ...chromeLaunchOptions
    };
    logger.debug({ source: 'puppeteer', message: 'launching browser' });
    try {
      browser = await launch(launchOptions);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Could not find')) {
        logger.info({
          source: 'progress',
          message: `Installing ${target} (puppeteer)`,
          pageId: undefined,
          data: {
            value: 1,
            max: 0
          }
        });
        const cliPath = await Npm.resolvePackageBinCommand(configuration, 'puppeteer', 'puppeteer');
        await Process.spawn('node', [cliPath, 'browsers', 'install', target], {
          signal
        }).closed;
        browser = await launch(launchOptions);
      } else {
        throw error;
      }
    }
    return {
      browserName: target,
      browserVersion: await browser.version()
    };
  };

  return {
    async setup(settings) {
      basicAuthentication = settings.basicAuthentication;
      deviceName = settings.device;
      isolation = settings.isolation;
      return await launchAndInstallIfNeeded(settings);
    },

    async newWindow(settings) {
      const { pageId } = settings;
      let page: Page | undefined;
      let context: BrowserContext | undefined;
      if (isolation === 'context') {
        if (isFirstWindow) {
          isFirstWindow = false;
          const defaultPages = await browser?.pages(true);
          await defaultPages?.[0]?.close();
        }
        context = await browser?.createBrowserContext();
        page = await context?.newPage();
      } else if (isFirstWindow) {
        isFirstWindow = false;
        const pages = await browser?.pages(true);
        page = pages?.[0];
      } else {
        page = await browser?.newPage({
          type: 'window'
        });
      }
      if (deviceName) {
        const knownDevices =
          (puppeteer as { KnownDevices?: Record<string, Parameters<Page['emulate']>[0]> }).KnownDevices ?? {};
        const device = knownDevices[deviceName];
        if (!device) {
          throw new RecoverableBrowserError(
            `Unknown device "${deviceName}", available devices: ${Object.keys(knownDevices).join(', ')}`
          );
        }
        await page?.emulate(device);
      }
      for (const script of settings.scripts) {
        await page?.evaluateOnNewDocument(script);
      }
      page
        ?.on('console', (message) => {
          handleConsoleMessage(message.type(), message.text(), pageId);
        })
        ?.on('response', (response) => {
          const request = response.request();
          handleNetworkResponse(
            pageId,
            request.url(),
            request.method(),
            response.status(),
            request.headers(),
            response.headers()
          );
        });
      if (basicAuthentication) {
        await page?.authenticate({
          username: basicAuthentication.username,
          password: basicAuthentication.password.reveal()
        });
      }
      await page?.goto(settings.url, { waitUntil: 'domcontentloaded' });
      return {
        async eval(script: string) {
          return await page?.evaluate(script);
        },
        async screenshot(path: string) {
          await page?.screenshot({ path });
        },
        async close() {
          if (context) {
            await context.close();
          } else {
            await page?.close();
          }
        }
      };
    },

    async shutdown() {
      await browser?.close();
    }
  };
};
