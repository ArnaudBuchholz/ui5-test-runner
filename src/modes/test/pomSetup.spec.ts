import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FileSystem } from '../../platform/FileSystem.js';
import { Host } from '../../platform/Host.js';
import { Http } from '../../platform/Http.js';
import { logger } from '../../platform/logger.js';
import type { Configuration } from '../../configuration/Configuration.js';

vi.mock(import('./unzip.js'), () => ({
  extractZip: vi.fn().mockResolvedValue(undefined)
}));

import { extractZip } from './unzip.js';
import { setupFromPom } from './pomSetup.js';

const MAVEN_URL = 'https://maven.example.com/repo';

const POM_XML = `<project><dependencies><dependency>
  <groupId>my.company</groupId><artifactId>my.company.lib</artifactId><version>1.0.0</version>
</dependency></dependencies></project>`;

const METADATA_XML = `<metadata><versioning><versions><version>1.0.1</version></versions></versioning></metadata>`;

const SNAPSHOT_METADATA_XML = `<metadata><versioning><snapshot>
  <timestamp>20231201.120000</timestamp><buildNumber>5</buildNumber>
</snapshot></versioning></metadata>`;

const CACHE_DIR = '/home/test/.cache/ui5-test-runner/maven/my.company.lib/1.0.1';

const makeConfig = () =>
  ({
    cwd: '~/ui5-test-runner/vitest',
    mavenUrl: MAVEN_URL
  }) as Configuration;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(Host.homedir).mockReturnValue('/home/test');
  vi.mocked(FileSystem.readFile).mockResolvedValue(Buffer.from(POM_XML));
  vi.mocked(FileSystem.stat).mockRejectedValue(new Error('not found'));
  vi.mocked(FileSystem.mkdir).mockResolvedValue(undefined);
  vi.mocked(FileSystem.rename).mockResolvedValue(undefined);
  vi.mocked(FileSystem.rm).mockResolvedValue(undefined);
  vi.mocked(Http.getAsText).mockResolvedValue(METADATA_XML);
  vi.mocked(Http.downloadToFile).mockResolvedValue(undefined);
});

describe('setupFromPom', () => {
  it('returns [] and warns when pom.xml is absent', async () => {
    const error = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    vi.mocked(FileSystem.readFile).mockRejectedValue(error);
    const result = await setupFromPom(makeConfig());
    expect(result).toStrictEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ source: 'setup' }));
  });

  it('returns [] when pom.xml has no <dependencies>', async () => {
    vi.mocked(FileSystem.readFile).mockResolvedValue(Buffer.from('<project></project>'));
    const result = await setupFromPom(makeConfig());
    expect(result).toStrictEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ source: 'setup' }));
  });

  it('queries maven-metadata.xml at {mavenUrl}/{groupPath}/{artifactId}/maven-metadata.xml', async () => {
    await setupFromPom(makeConfig());
    expect(Http.getAsText).toHaveBeenCalledWith(`${MAVEN_URL}/my/company/my.company.lib/maven-metadata.xml`);
  });

  it('skips download when artifact cache dir already exists', async () => {
    vi.mocked(FileSystem.stat).mockResolvedValue({} as never);
    await setupFromPom(makeConfig());
    expect(Http.downloadToFile).not.toHaveBeenCalled();
    expect(extractZip).not.toHaveBeenCalled();
  });

  it('downloads {artifactId}-{resolvedVersion}-sources.zip and extracts to cache dir', async () => {
    await setupFromPom(makeConfig());
    expect(Http.downloadToFile).toHaveBeenCalledWith(
      `${MAVEN_URL}/my/company/my.company.lib/1.0.1/my.company.lib-1.0.1-sources.zip`,
      '/tmp/my.company.lib-1.0.1-sources.zip'
    );
    expect(extractZip).toHaveBeenCalledWith(
      '/tmp/my.company.lib-1.0.1-sources.zip',
      expect.stringMatching(/^\/tmp\/ui5-test-runner-maven-my\.company\.lib-1\.0\.1-/)
    );
    expect(FileSystem.rm).toHaveBeenCalledWith('/tmp/my.company.lib-1.0.1-sources.zip');
  });

  it('returns LibraryMapping with resourcesSubFolder = artifactId with dots replaced by slashes', async () => {
    const result = await setupFromPom(makeConfig());
    expect(result).toStrictEqual([{ resourcesSubFolder: 'my/company/lib', sourceFolder: CACHE_DIR }]);
  });

  it('resolves snapshot version from snapshot-specific metadata', async () => {
    const SNAPSHOT_POM = `<project><dependencies><dependency>
      <groupId>my.company</groupId><artifactId>my.company.lib</artifactId><version>1.0.0-SNAPSHOT</version>
    </dependency></dependencies></project>`;
    vi.mocked(FileSystem.readFile).mockResolvedValue(Buffer.from(SNAPSHOT_POM));
    vi.mocked(Http.getAsText)
      .mockResolvedValueOnce(
        `<metadata><versioning><versions><version>1.0.0-SNAPSHOT</version></versions></versioning></metadata>`
      )
      .mockResolvedValueOnce(SNAPSHOT_METADATA_XML);
    await setupFromPom(makeConfig());
    expect(Http.getAsText).toHaveBeenCalledWith(
      `${MAVEN_URL}/my/company/my.company.lib/1.0.0-SNAPSHOT/maven-metadata.xml`
    );
    expect(Http.downloadToFile).toHaveBeenCalledWith(
      expect.stringContaining('my.company.lib-1.0.0-20231201.120000-5-sources.zip') as string,
      expect.any(String) as string
    );
  });

  it('downloads to temp dir then renames to cache dir', async () => {
    await setupFromPom(makeConfig());
    expect(FileSystem.mkdir).toHaveBeenCalledWith(
      expect.stringMatching(/^\/tmp\/ui5-test-runner-maven-my\.company\.lib-1\.0\.1-/),
      { recursive: true }
    );
    expect(FileSystem.rename).toHaveBeenCalledWith(
      expect.stringMatching(/^\/tmp\/ui5-test-runner-maven-my\.company\.lib-1\.0\.1-/),
      CACHE_DIR
    );
  });
});
