import { vi, beforeAll, afterAll, describe, it, expect } from 'vitest';
import { testBrowser, testBrowserBasicAuth } from './browser.test.js';
import { Npm } from '../Npm.js';
import { serve } from 'reserve';
import type { Server } from 'reserve';
import { agentLogPrefix } from '../types/AgentState.js';
// Need to import native APIs to enable testing
import { rm, mkdir } from 'node:fs/promises';
import { platform, release } from 'node:os';
import { __sourcesRoot, Path } from '../platform/index.js';

vi.mock('./patchWdioLogger.js');

const mockNpmImport = vi.spyOn(Npm, 'import');

const BROWSERS_TEST = process.env['BROWSERS_TEST'] ?? '';

// Firefox (155) cannot resolve a --profile path in headless mode on macOS 26+
// (Darwin >= 27): unlike GUI mode it has no default-profile fallback, so it
// aborts with "Could not find profile folder". Puppeteer always runs headless,
// so puppeteer + firefox cannot be launched there. Skip it on that environment.
const DARWIN_MAJOR_WITHOUT_HEADLESS_FIREFOX_PROFILE = 27;
const canRunPuppeteerFirefox =
  platform() !== 'darwin' || Number(release().split('.', 1)[0]) < DARWIN_MAJOR_WITHOUT_HEADLESS_FIREFOX_PROFILE;

let server: Server | undefined;
let closedPages: number[] = [];

beforeAll(async () => {
  const temporaryPath = Path.join(__sourcesRoot, `../tmp/browsers`);
  try {
    await rm(temporaryPath, { recursive: true });
  } catch {
    // ignore
  }
  await mkdir(temporaryPath, { recursive: true });

  server = serve({
    port: 0,
    mappings: [
      {
        match: '/console-log.html',
        custom: () => [
          `<html><script>console.log('Hello World !')</script></html>`,
          { headers: { 'content-type': 'text/html; charset=UTF-8' } }
        ]
      },
      {
        match: '/console-warn.html',
        custom: () => [
          `<html><script>console.warn('Hello World !')</script></html>`,
          { headers: { 'content-type': 'text/html; charset=UTF-8' } }
        ]
      },
      {
        match: '/console-error.html',
        custom: () => [
          `<html><script>console.error('Hello World !')</script></html>`,
          { headers: { 'content-type': 'text/html; charset=UTF-8' } }
        ]
      },
      {
        match: '/console-debug.html',
        custom: () => [
          `<html><script>console.debug('Hello World !')</script></html>`,
          { headers: { 'content-type': 'text/html; charset=UTF-8' } }
        ]
      },
      {
        match: '/agent-log.html',
        custom: () => [
          `<html><script>console.debug('${agentLogPrefix}Hello World !')</script></html>`,
          { headers: { 'content-type': 'text/html; charset=UTF-8' } }
        ]
      },
      {
        match: '/agent-warn.html',
        custom: () => [
          `<html><script>console.warn('${agentLogPrefix}Hello World !')</script></html>`,
          { headers: { 'content-type': 'text/html; charset=UTF-8' } }
        ]
      },
      {
        match: '/agent-error.html',
        custom: () => [
          `<html><script>console.error('${agentLogPrefix}Hello World !')</script></html>`,
          { headers: { 'content-type': 'text/html; charset=UTF-8' } }
        ]
      },
      {
        match: '/network.html',
        custom: () => [
          `<html>
            <script src="hello.js"></script>
            <script src="not_found.js"></script>
            <script src="server_error.js"></script>
          </html>`,
          { headers: { 'content-type': 'text/html; charset=UTF-8' } }
        ]
      },
      {
        match: '/hello.js',
        custom: () => [
          `console.log('Hello World !')`,
          { headers: { 'content-type': 'text/javascript; charset=UTF-8' } }
        ]
      },
      {
        match: '/basic-auth.html',
        custom: (request) => {
          if (request.headers?.['authorization']) {
            const encoded = /^Basic (.+)$/.exec(request.headers['authorization'])?.[1] ?? '';
            const [user, pass] = Buffer.from(encoded, 'base64').toString().split(':', 2);
            if (user === 'testUser' && pass === 'testPass') {
              return [
                `<html><h1>Authenticated</h1></html>`,
                { headers: { 'content-type': 'text/html; charset=UTF-8' } }
              ];
            }
          }
          return ['', { statusCode: 401, headers: { 'WWW-Authenticate': 'Basic realm=""' } }];
        }
      },
      {
        match: '/page.html',
        custom: () => [
          `<html><h1>Hello World !</h1></html>`,
          { headers: { 'content-type': 'text/html; charset=UTF-8' } }
        ]
      },
      {
        match: '/server_error.js',
        status: 500
      },
      {
        match: '/track-close.html',
        custom: () => [
          `<html><script>
            const pageId = new URLSearchParams(location.search).get('pageId');
            let closed = false;
            const close = () => { if (!closed) { closed = true; navigator.sendBeacon('/closed?pageId=' + pageId); } };
            document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && close());
            window.addEventListener('pagehide', event => !event.persisted && close());
          </script></html>`,
          { headers: { 'content-type': 'text/html; charset=UTF-8' } }
        ]
      },
      {
        match: '/closed',
        custom: (request) => {
          const url = new URL(request.url ?? '', 'https://x');
          if (request.method === 'POST') {
            closedPages.push(Number(url.searchParams.get('pageId')));
            return ['', { statusCode: 204 }];
          }
          if (request.method === 'DELETE') {
            closedPages = [];
            return ['', { statusCode: 204 }];
          }
          return [JSON.stringify(closedPages), { headers: { 'content-type': 'application/json' } }];
        }
      },
      {
        status: 404
      }
    ]
  });
  const { promise, resolve } = Promise.withResolvers<void>();
  server.on('ready', ({ port }) => {
    process.env['BROWSERS_SERVER_URL'] = `http://localhost:${port}/`;
    process.env['BROWSERS_BASIC_AUTH_URL'] = `http://localhost:${port}/basic-auth.html`;
    if (BROWSERS_TEST === 'SERVER_ONLY') {
      // Block forever — the server stays up for BROWSER_ONLY runs
      console.log(process.env['BROWSERS_SERVER_URL']);
    } else {
      resolve();
    }
  });
  return promise;
}, 0);

afterAll(() => server?.close());

if (BROWSERS_TEST === 'puppeteer' || BROWSERS_TEST === '') {
  testBrowser({
    name: 'puppeteer',
    label: 'puppeteer + chrome (default)',
    failedSetupTestCases: [
      {
        label: 'launch fails',
        setup: () => {
          mockNpmImport.mockResolvedValueOnce({
            launch() {
              throw new Error('Failed');
            }
          });
        }
      }
    ]
  });
  testBrowserBasicAuth({ name: 'puppeteer', label: 'puppeteer + chrome (default)' });
}

if (BROWSERS_TEST === 'puppeteer-firefox' || BROWSERS_TEST === '') {
  if (canRunPuppeteerFirefox) {
    testBrowser({
      name: 'puppeteer',
      label: 'puppeteer + firefox',
      browserSettings: { browser: 'firefox' }
    });
  } else {
    // headless Firefox cannot load a --profile path on macOS 26+ (Darwin >= 27),
    // so puppeteer + firefox is unsupported there. Register a suite documenting the
    // skip so the file always has a runnable test (vitest rejects empty test files).
    describe('puppeteer + firefox', () => {
      it('is not supported on macOS 26+ (Darwin >= 27): headless Firefox cannot load a --profile path', () => {
        expect(canRunPuppeteerFirefox).toBe(false);
      });
    });
  }
}

if (BROWSERS_TEST === 'playwright' || BROWSERS_TEST === '') {
  testBrowser({
    name: 'playwright',
    label: 'playwright + chromium (default)',
    failedSetupTestCases: [
      {
        label: 'launch fails',
        setup: () => {
          mockNpmImport.mockResolvedValueOnce({
            chromium: {
              launch() {
                throw new Error('Failed');
              }
            }
          });
        }
      }
    ]
  });
  testBrowserBasicAuth({ name: 'playwright', label: 'playwright + chromium (default)' });
}

if (BROWSERS_TEST === 'webdriverio' || BROWSERS_TEST === '') {
  testBrowser({
    name: 'webdriverio',
    label: 'webdriverio + chrome (default)',
    failedSetupTestCases: [
      {
        label: 'launch fails',
        setup: () => {
          mockNpmImport.mockResolvedValueOnce({
            remote() {
              return Promise.reject(new Error('Failed'));
            }
          });
        }
      }
    ]
  });
}

if (BROWSERS_TEST === 'selenium-webdriver' || BROWSERS_TEST === '') {
  testBrowser({
    name: 'selenium-webdriver',
    label: 'selenium-webdriver + chrome (default)',
    failedSetupTestCases: [
      {
        label: 'launch fails',
        setup: () => {
          mockNpmImport.mockResolvedValueOnce({
            Builder: class {
              forBrowser() {
                return this;
              }
              setChromeOptions() {
                return this;
              }
              build() {
                throw new Error('Failed');
              }
            },
            Browser: { CHROME: 'chrome' }
          });
          mockNpmImport.mockResolvedValueOnce({
            Options: class {
              addArguments() {
                return this;
              }
              enableBidi() {
                return this;
              }
            }
          });
        }
      }
    ]
  });
}
