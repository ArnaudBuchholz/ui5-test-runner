import { Http } from '../../platform/Http.js';
import { FileSystem } from '../../platform/FileSystem.js';
import { Host } from '../../platform/Host.js';
import { Path } from '../../platform/Path.js';
import { isUi5VersionString } from '../../configuration/validators/ui5Source.js';
import type { Configuration } from '../../configuration/Configuration.js';
import { extractZip } from './unzip.js';

export async function downloadUi5IfNeeded(configuration: Configuration): Promise<void> {
  if (!isUi5VersionString(configuration.ui5)) {
    return;
  }
  const version = configuration.ui5;
  const cacheDirectory = Path.join(Host.homedir(), '.cache', 'ui5-test-runner', 'ui5', version);
  try {
    await FileSystem.stat(cacheDirectory);
    configuration.ui5 = cacheDirectory;
    return;
  } catch {
    // cache miss, proceed with download
  }
  const zipPath = Path.join(Host.tmpdir(), 'sapui5-rt-' + version + '.zip');
  const downloadUrl = configuration.ui5CdnUrl.replace('{version}', () => version);
  await Http.downloadToFile(downloadUrl, zipPath);
  const temporaryDirectory = Path.join(Host.tmpdir(), 'ui5-test-runner-ui5-' + version + '-' + Date.now().toString(36));
  await FileSystem.mkdir(temporaryDirectory, { recursive: true });
  try {
    await extractZip(zipPath, temporaryDirectory);
    await FileSystem.rename(temporaryDirectory, cacheDirectory);
  } catch (error) {
    await FileSystem.rm(temporaryDirectory, { recursive: true, force: true });
    throw error;
  }
  await FileSystem.rm(zipPath);
  configuration.ui5 = cacheDirectory;
}
