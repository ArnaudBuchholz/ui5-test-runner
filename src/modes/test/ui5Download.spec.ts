import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FileSystem } from '../../platform/FileSystem.js';
import { Host } from '../../platform/Host.js';
import { Http } from '../../platform/Http.js';
import type { Configuration } from '../../configuration/Configuration.js';

vi.mock(import('./unzip.js'), () => ({
  extractZip: vi.fn().mockResolvedValue(undefined)
}));

import { extractZip } from './unzip.js';
import { downloadUi5IfNeeded } from './ui5Download.js';

const CACHE_DIR = '/home/test/.cache/ui5-test-runner/ui5/1.120.0';

const makeConfig = (ui5: string) =>
  ({
    ui5,
    ui5CdnUrl: 'https://tools.hana.ondemand.com/additional/sapui5-rt-{version}.zip'
  }) as Configuration;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(Host.homedir).mockReturnValue('/home/test');
  vi.mocked(FileSystem.stat).mockResolvedValue({} as never);
  vi.mocked(FileSystem.mkdir).mockResolvedValue(undefined);
  vi.mocked(FileSystem.rename).mockResolvedValue(undefined);
  vi.mocked(FileSystem.rm).mockResolvedValue(undefined);
  vi.mocked(Http.downloadToFile).mockResolvedValue(undefined);
});

describe('downloadUi5IfNeeded', () => {
  it('does nothing when configuration.ui5 is a URL', async () => {
    const configuration = makeConfig('https://ui5.sap.com');
    await downloadUi5IfNeeded(configuration);
    expect(Http.downloadToFile).not.toHaveBeenCalled();
    expect(FileSystem.stat).not.toHaveBeenCalled();
    expect(configuration.ui5).toBe('https://ui5.sap.com');
  });

  it('skips download when cache dir already exists (stat resolves)', async () => {
    const configuration = makeConfig('1.120.0');
    await downloadUi5IfNeeded(configuration);
    expect(Http.downloadToFile).not.toHaveBeenCalled();
  });

  it('rewrites configuration.ui5 to cache dir when cache exists', async () => {
    const configuration = makeConfig('1.120.0');
    await downloadUi5IfNeeded(configuration);
    expect(configuration.ui5).toBe(CACHE_DIR);
  });

  it('downloads, extracts to temp dir, then renames to cache dir', async () => {
    vi.mocked(FileSystem.stat).mockRejectedValue(new Error('not found'));
    const configuration = makeConfig('1.120.0');
    await downloadUi5IfNeeded(configuration);
    expect(Http.downloadToFile).toHaveBeenCalled();
    expect(extractZip).toHaveBeenCalledWith(
      '/tmp/sapui5-rt-1.120.0.zip',
      expect.stringMatching(/^\/tmp\/ui5-test-runner-ui5-1\.120\.0-/)
    );
    expect(FileSystem.rename).toHaveBeenCalledWith(
      expect.stringMatching(/^\/tmp\/ui5-test-runner-ui5-1\.120\.0-/),
      CACHE_DIR
    );
    expect(configuration.ui5).toBe(CACHE_DIR);
  });

  it('builds the download URL by substituting {version} in ui5CdnUrl', async () => {
    vi.mocked(FileSystem.stat).mockRejectedValue(new Error('not found'));
    const configuration = makeConfig('1.120.0');
    await downloadUi5IfNeeded(configuration);
    expect(Http.downloadToFile).toHaveBeenCalledWith(
      'https://tools.hana.ondemand.com/additional/sapui5-rt-1.120.0.zip',
      expect.any(String) as string
    );
  });

  it('removes the ZIP file after extraction', async () => {
    vi.mocked(FileSystem.stat).mockRejectedValue(new Error('not found'));
    await downloadUi5IfNeeded(makeConfig('1.120.0'));
    expect(FileSystem.rm).toHaveBeenCalledWith('/tmp/sapui5-rt-1.120.0.zip');
  });

  it('removes partial temp dir on extraction failure', async () => {
    vi.mocked(FileSystem.stat).mockRejectedValue(new Error('not found'));
    vi.mocked(extractZip).mockRejectedValue(new Error('bad zip'));
    const configuration = makeConfig('1.120.0');
    await expect(downloadUi5IfNeeded(configuration)).rejects.toThrow('bad zip');
    expect(FileSystem.rm).toHaveBeenCalledWith(expect.stringMatching(/^\/tmp\/ui5-test-runner-ui5-1\.120\.0-/), {
      recursive: true,
      force: true
    });
  });
});
