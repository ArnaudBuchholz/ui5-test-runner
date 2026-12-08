import { FileSystem, Path } from '../platform/index.js';
import type { Configuration } from '../configuration/Configuration.js';
import { redactSecrets } from '../utils/node/anonymize.js';
import { toPlainObject } from '../utils/shared/object.js';
import { Folder } from '../utils/node/Folder.js';
import { start } from '../start.js';
import { end } from '../end.js';

export const dumpConfig = async (configuration: Configuration): Promise<void> => {
  const json = JSON.stringify(redactSecrets(toPlainObject(configuration)), null, 2);
  console.log(json);
  await Folder.create(configuration.reportDir);
  await start(configuration);
  await FileSystem.writeFile(Path.join(configuration.reportDir, 'dump-config.json'), json, 'utf8');
  await end(configuration);
};
