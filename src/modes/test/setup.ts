import type { Configuration } from '../../configuration/Configuration.js';
import { downloadUi5IfNeeded } from './ui5Download.js';
import { setupFromPom } from './pomSetup.js';

export const setup = async (configuration: Configuration): Promise<void> => {
  await downloadUi5IfNeeded(configuration);
  if (!configuration.usePom) {
    return;
  }
  const mappings = await setupFromPom(configuration);
  configuration.lib = [...mappings, ...(configuration.lib ?? [])];
};
