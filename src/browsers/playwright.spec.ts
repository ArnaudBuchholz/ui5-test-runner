import { it, expect, vi, beforeEach } from 'vitest';
import { Npm } from '../Npm.js';
import { Process, logger } from '../platform/index.js';
import type { Configuration } from '../configuration/Configuration.js';
import { factory } from './playwright.js';

const NO_CONFIGURATION = {} as Configuration;
const ABORT_SIGNAL = new AbortController().signal;

const PLAYWRIGHT_CLI_PATH = '/prefix/node_modules/playwright/cli.js';

const npmImportSpy = vi.spyOn(Npm, 'import');
const npmResolvePackageBinCommandSpy = vi.spyOn(Npm, 'resolvePackageBinCommand');

const makeContext = () => ({
  pages: vi.fn().mockReturnValue([]),
  close: vi.fn().mockResolvedValue(undefined),
  newPage: vi.fn().mockResolvedValue({
    addInitScript: vi.fn().mockResolvedValue(undefined),
    on: vi.fn().mockReturnThis(),
    goto: vi.fn().mockResolvedValue(undefined),
    evaluate: vi.fn().mockResolvedValue(undefined),
    screenshot: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined)
  })
});

const makeBrowser = (context: ReturnType<typeof makeContext>) => ({
  browserType: vi.fn().mockReturnValue({ name: vi.fn().mockReturnValue('chromium') }),
  version: vi.fn().mockReturnValue('120.0'),
  on: vi.fn().mockReturnThis(),
  newContext: vi.fn().mockResolvedValue(context),
  close: vi.fn().mockResolvedValue(undefined)
});

beforeEach(() => {
  vi.clearAllMocks();
  npmImportSpy.mockResolvedValue(undefined);
});

it('installs chromium and retries when launch throws "Executable doesn\'t" error', async () => {
  const context = makeContext();
  const browser = makeBrowser(context);
  const chromium = {
    launch: vi.fn().mockRejectedValueOnce(new Error("Executable doesn't exist")).mockResolvedValueOnce(browser)
  };
  npmImportSpy.mockResolvedValue({ chromium });
  npmResolvePackageBinCommandSpy.mockResolvedValue(PLAYWRIGHT_CLI_PATH);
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

  expect(npmResolvePackageBinCommandSpy).toHaveBeenCalledWith(NO_CONFIGURATION, 'playwright', 'playwright');
  expect(Process.spawn).toHaveBeenCalledWith('node', [PLAYWRIGHT_CLI_PATH, 'install', 'chromium'], expect.any(Object));
  expect(chromium.launch).toHaveBeenCalledTimes(2);
  expect(logger.info).toHaveBeenCalledWith(expect.objectContaining({ source: 'progress' }));
});

it('rethrows when launch throws an error unrelated to missing executable', async () => {
  const chromium = {
    launch: vi.fn().mockRejectedValue(new Error('some other error'))
  };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await expect(instance.setup({})).rejects.toThrow('some other error');
  expect(Process.spawn).not.toHaveBeenCalled();
});

it('forwards ignoreDefaultArgs: true from browserOptions to launch', async () => {
  const context = makeContext();
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ options: { ignoreDefaultArgs: true } });

  expect(chromium.launch).toHaveBeenCalledWith(expect.objectContaining({ ignoreDefaultArgs: true }));
});

it('forwards ignoreDefaultArgs array from browserOptions to launch', async () => {
  const context = makeContext();
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ options: { ignoreDefaultArgs: ['--enable-automation'] } });

  expect(chromium.launch).toHaveBeenCalledWith(expect.objectContaining({ ignoreDefaultArgs: ['--enable-automation'] }));
});

it('omits ignoreDefaultArgs from launch when not set in browserOptions', async () => {
  const context = makeContext();
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});

  expect(chromium.launch).toHaveBeenCalledWith(
    expect.not.objectContaining({ ignoreDefaultArgs: expect.anything() as unknown })
  );
});

it('forwards args from browserOptions to launch', async () => {
  const context = makeContext();
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ options: { args: ['--no-sandbox'] } });

  expect(chromium.launch).toHaveBeenCalledWith(
    expect.objectContaining({ args: expect.arrayContaining(['--no-sandbox']) as string[] })
  );
});

it('does not create a shared context at setup when isolation is context', async () => {
  const context = makeContext();
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ isolation: 'context' });

  expect(browser.newContext).not.toHaveBeenCalled();
});

it('creates a fresh context per window when isolation is context', async () => {
  const context = makeContext();
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ isolation: 'context' });
  await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  await instance.newWindow({ pageId: 2, scripts: [], url: 'https://example.test/b' });

  expect(browser.newContext).toHaveBeenCalledTimes(2);
});

it('closes the window context on close when isolation is context', async () => {
  const context = makeContext();
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({ isolation: 'context' });
  const window = await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  await window.close();

  expect(context.close).toHaveBeenCalledOnce();
});

it('reuses a single shared context for every window without isolation', async () => {
  const context = makeContext();
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});
  await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  await instance.newWindow({ pageId: 2, scripts: [], url: 'https://example.test/b' });

  expect(browser.newContext).toHaveBeenCalledOnce();
});

const makePage = () => ({
  addInitScript: vi.fn().mockResolvedValue(undefined),
  on: vi.fn().mockReturnThis(),
  goto: vi.fn().mockResolvedValue(undefined),
  evaluate: vi.fn().mockResolvedValue(undefined),
  screenshot: vi.fn().mockResolvedValue(undefined),
  close: vi.fn().mockResolvedValue(undefined)
});

it('aborts the window crashed signal when the browser disconnects', async () => {
  const context = makeContext();
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});
  const window = await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  const disconnectHandler = browser.on.mock.calls.find(([event]) => event === 'disconnected')![1] as () => void;
  disconnectHandler();

  expect(window.crashed?.aborted).toBe(true);
});

it('aborts the window crashed signal when the page crashes', async () => {
  const page = makePage();
  const context = makeContext();
  context.newPage.mockResolvedValue(page);
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});
  const window = await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  const crashHandler = page.on.mock.calls.find(([event]) => event === 'crash')![1] as () => void;
  crashHandler();

  expect(window.crashed?.aborted).toBe(true);
});

it('does not abort a sibling window crashed signal when one page crashes', async () => {
  const pageA = makePage();
  const pageB = makePage();
  const context = makeContext();
  context.newPage.mockResolvedValueOnce(pageA).mockResolvedValueOnce(pageB);
  const browser = makeBrowser(context);
  const chromium = { launch: vi.fn().mockResolvedValue(browser) };
  npmImportSpy.mockResolvedValue({ chromium });

  const instance = await factory(NO_CONFIGURATION, ABORT_SIGNAL);
  await instance.setup({});
  await instance.newWindow({ pageId: 1, scripts: [], url: 'https://example.test/a' });
  const windowB = await instance.newWindow({ pageId: 2, scripts: [], url: 'https://example.test/b' });
  const pageACrashHandler = pageA.on.mock.calls.find(([event]) => event === 'crash')![1] as () => void;
  pageACrashHandler();

  expect(windowB.crashed?.aborted).toBe(false);
});
