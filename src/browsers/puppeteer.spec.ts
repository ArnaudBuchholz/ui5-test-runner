import { it, expect, vi, beforeEach } from 'vitest';
import { Npm } from '../Npm.js';
import { Process, logger } from '../platform/index.js';
import type { Configuration } from '../configuration/Configuration.js';
import { factory } from './puppeteer.js';
import { RecoverableBrowserError } from './RecoverableBrowserError.js';

const NO_CONFIGURATION = {} as Configuration;
const ABORT_SIGNAL = new AbortController().signal;

const PUPPETEER_CLI_PATH = '/prefix/node_modules/puppeteer/lib/puppeteer/node/cli.js';

const npmImportSpy = vi.spyOn(Npm, 'import');
const npmResolvePackageBinCommandSpy = vi.spyOn(Npm, 'resolvePackageBinCommand');

const makePage = () => ({
  evaluateOnNewDocument: vi.fn().mockResolvedValue(undefined),
  on: vi.fn().mockReturnThis(),
  authenticate: vi.fn().mockResolvedValue(undefined),
  emulate: vi.fn().mockResolvedValue(undefined),
  goto: vi.fn().mockResolvedValue(undefined),
  evaluate: vi.fn().mockResolvedValue(undefined),
  screenshot: vi.fn().mockResolvedValue(undefined),
  close: vi.fn().mockResolvedValue(undefined)
});

const makeContext = (page: ReturnType<typeof makePage>) => ({
  newPage: vi.fn().mockResolvedValue(page),
  close: vi.fn().mockResolvedValue(undefined)
});

const makeBrowser = (page: ReturnType<typeof makePage>, context = makeContext(page)) => ({
  version: vi.fn().mockResolvedValue('120.0.0'),
  on: vi.fn().mockReturnThis(),
  pages: vi.fn().mockResolvedValue([page]),
  newPage: vi.fn().mockResolvedValue(page),
  createBrowserContext: vi.fn().mockResolvedValue(context),
  close: vi.fn().mockResolvedValue(undefined)
});

beforeEach(() => {
  vi.clearAllMocks();
  npmImportSpy.mockResolvedValue(undefined);
});

it('installs the browser and retries when launch throws "Could not find" error', async () => {
  const page = makePage();
  const browser = makeBrowser(page);
  const launch = vi
    .fn()
    .mockRejectedValueOnce(new Error('Could not find Chrome (ver. 120)'))
    .mockResolvedValueOnce(browser);
  npmImportSpy.mockResolvedValue({ launch });
  npmResolvePackageBinCommandSpy.mockResolvedValue(PUPPETEER_CLI_PATH);
  vi.mocked(Process.spawn).mockReturnValue({
    pid: 1,
    stdout: '',
    stderr: '',
    closed: Promise.resolve(),
    code: 0,
    kill: vi.fn()
  });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});

  expect(npmResolvePackageBinCommandSpy).toHaveBeenCalledWith(NO_CONFIGURATION, 'puppeteer', 'puppeteer');
  expect(Process.spawn).toHaveBeenCalledWith(
    'node',
    [PUPPETEER_CLI_PATH, 'browsers', 'install', 'chrome'],
    expect.any(Object)
  );
  expect(launch).toHaveBeenCalledTimes(2);
  expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ source: 'progress' }));
});

it('rethrows when launch throws an error unrelated to missing browser', async () => {
  const launch = vi.fn().mockRejectedValue(new Error('permission denied'));
  npmImportSpy.mockResolvedValue({ launch });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await expect(instance.setup({})).rejects.toThrow('permission denied');
  expect(Process.spawn).not.toHaveBeenCalled();
});

it('emulates the requested known device before navigating', async () => {
  const page = makePage();
  const browser = makeBrowser(page);
  const device = { viewport: { width: 375, height: 812, isMobile: true, hasTouch: true }, userAgent: 'iPhone' };
  npmImportSpy.mockResolvedValue({ launch: vi.fn().mockResolvedValue(browser), KnownDevices: { 'iPhone X': device } });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ device: 'iPhone X' });
  await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test' });

  expect(page.emulate).toHaveBeenCalledWith(device);
  expect(page.emulate).toHaveBeenCalledBefore(page.goto);
});

it('rejects an unknown device name and lists the available devices', async () => {
  const page = makePage();
  const browser = makeBrowser(page);
  npmImportSpy.mockResolvedValue({ launch: vi.fn().mockResolvedValue(browser), KnownDevices: { 'iPhone X': {} } });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ device: 'no-such-device' });

  await expect(instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test' })).rejects.toThrow(
    'Unknown device "no-such-device", available devices: iPhone X'
  );
  await expect(instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test' })).rejects.toBeInstanceOf(
    RecoverableBrowserError
  );
  expect(page.goto).not.toHaveBeenCalled();
});

it('forwards ignoreDefaultArgs: true from browserOptions to launch', async () => {
  const page = makePage();
  const browser = makeBrowser(page);
  const launch = vi.fn().mockResolvedValue(browser);
  npmImportSpy.mockResolvedValue({ launch });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ options: { ignoreDefaultArgs: true } });

  expect(launch).toHaveBeenCalledWith(expect.objectContaining({ ignoreDefaultArgs: true }));
});

it('forwards ignoreDefaultArgs array from browserOptions to launch', async () => {
  const page = makePage();
  const browser = makeBrowser(page);
  const launch = vi.fn().mockResolvedValue(browser);
  npmImportSpy.mockResolvedValue({ launch });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ options: { ignoreDefaultArgs: ['--enable-automation'] } });

  expect(launch).toHaveBeenCalledWith(expect.objectContaining({ ignoreDefaultArgs: ['--enable-automation'] }));
});

it('omits ignoreDefaultArgs from launch when not set in browserOptions', async () => {
  const page = makePage();
  const browser = makeBrowser(page);
  const launch = vi.fn().mockResolvedValue(browser);
  npmImportSpy.mockResolvedValue({ launch });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});

  expect(launch).toHaveBeenCalledWith(expect.not.objectContaining({ ignoreDefaultArgs: expect.anything() as unknown }));
});

it('creates a fresh browser context per window when isolation is context', async () => {
  const page = makePage();
  const browser = makeBrowser(page);
  npmImportSpy.mockResolvedValue({ launch: vi.fn().mockResolvedValue(browser) });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ isolation: 'context' });
  await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  await instance.newWindow({ pageId: 2, scripts: [], url: 'https://example.test/b' });

  expect(browser.createBrowserContext).toHaveBeenCalledTimes(2);
});

it('closes the leftover default page once when isolation is context', async () => {
  const defaultPage = makePage();
  const page = makePage();
  const context = makeContext(page);
  const browser = makeBrowser(page, context);
  browser.pages.mockResolvedValue([defaultPage]);
  npmImportSpy.mockResolvedValue({ launch: vi.fn().mockResolvedValue(browser) });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ isolation: 'context' });
  await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  await instance.newWindow({ pageId: 2, scripts: [], url: 'https://example.test/b' });

  expect(defaultPage.close).toHaveBeenCalledOnce();
});

it('closes the browser context on close when isolation is context', async () => {
  const page = makePage();
  const context = makeContext(page);
  const browser = makeBrowser(page, context);
  npmImportSpy.mockResolvedValue({ launch: vi.fn().mockResolvedValue(browser) });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ isolation: 'context' });
  const window = await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  await window.close();

  expect(context.close).toHaveBeenCalledOnce();
});

it('opens windows as tabs without a browser context when isolation is none', async () => {
  const page = makePage();
  const browser = makeBrowser(page);
  npmImportSpy.mockResolvedValue({ launch: vi.fn().mockResolvedValue(browser) });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});
  await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });

  expect(browser.createBrowserContext).not.toHaveBeenCalled();
});

it('aborts the window crashed signal when the browser disconnects', async () => {
  const page = makePage();
  const browser = makeBrowser(page);
  npmImportSpy.mockResolvedValue({ launch: vi.fn().mockResolvedValue(browser) });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});
  const window = await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  const disconnectHandler = browser.on.mock.calls.find(([event]) => event === 'disconnected')![1] as () => void;
  disconnectHandler();

  expect(window.crashed?.aborted).toBe(true);
});

it('aborts the window crashed signal when the page emits an error', async () => {
  const page = makePage();
  const browser = makeBrowser(page);
  npmImportSpy.mockResolvedValue({ launch: vi.fn().mockResolvedValue(browser) });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});
  const window = await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  const errorHandler = page.on.mock.calls.find(([event]) => event === 'error')![1] as () => void;
  errorHandler();

  expect(window.crashed?.aborted).toBe(true);
});

it('does not abort a sibling window crashed signal when one page emits an error', async () => {
  const pageA = makePage();
  const pageB = makePage();
  const browser = makeBrowser(pageA);
  browser.newPage.mockResolvedValue(pageB);
  npmImportSpy.mockResolvedValue({ launch: vi.fn().mockResolvedValue(browser) });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});
  await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  const windowB = await instance.newWindow({ pageId: 2, scripts: [], url: 'https://example.test/b' });
  const pageAErrorHandler = pageA.on.mock.calls.find(([event]) => event === 'error')![1] as () => void;
  pageAErrorHandler();

  expect(windowB.crashed?.aborted).toBe(false);
});
