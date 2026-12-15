import { FileSystem, logger, Path } from '../../platform/index.js';
import type { Configuration as REserveConfiguration } from 'reserve';
import type { Configuration } from '../../configuration/Configuration.js';

const hasFolder = async (path: string): Promise<boolean> => {
  try {
    await FileSystem.stat(path);
    return true;
  } catch {
    return false;
  }
};

export const buildREserveConfiguration = async (configuration: Configuration): Promise<REserveConfiguration> => {
  const resourcesMatch = /\/((?:test-)?resources\/.*)/; // Captured value never starts with /
  const { ui5 } = configuration;
  const isLocalUi5 = !ui5.startsWith('http://') && !ui5.startsWith('https://');
  const ui5Mappings: REserveConfiguration['mappings'] = isLocalUi5
    ? [{ method: 'GET,HEAD', match: resourcesMatch, cwd: ui5, file: '$1' }]
    : [
        {
          method: 'GET,HEAD',
          match: resourcesMatch,
          url: new URL('$1', ui5.endsWith('/') ? ui5 : ui5 + '/').href,
          'ignore-unverifiable-certificate': true
        }
      ];
  const webapp = Path.join(configuration.webapp, '.'); // strips trailing slash (REserve requires no trailing slash)

  const coverageMappings: REserveConfiguration['mappings'] = configuration.coverage
    ? [
        {
          // eslint-disable-next-line security/detect-unsafe-regex, sonarjs/super-linear-regex -- kind of safe
          match: /(.*\.js)(\?.*)?$/,
          cwd: Path.join(configuration.coverageTempDir, 'instrumented'),
          file: '$1'
        }
      ]
    : [];

  const libMappings: REserveConfiguration['mappings'] = [];
  const libEntries = configuration.lib ?? [];
  for (const { resourcesSubFolder, sourceFolder } of libEntries) {
    // eslint-disable-next-line security/detect-non-literal-regexp -- resourcesSubFolder is validated
    const match = new RegExp(String.raw`^/resources/${resourcesSubFolder}/(.*?)(?:\?.*)?$`);
    if (configuration.coverage && sourceFolder.startsWith(configuration.cwd)) {
      const instrumentedCwd = Path.join(
        configuration.coverageTempDir,
        'instrumented',
        sourceFolder.slice(configuration.cwd.length)
      );
      libMappings.push({ match, cwd: instrumentedCwd, file: '$1' });
    }
    libMappings.push({ match, cwd: sourceFolder, file: '$1' });
  }

  const isWebappHasResources =
    (await hasFolder(Path.join(webapp, 'resources'))) || (await hasFolder(Path.join(webapp, 'test-resources')));

  const webappResourcesMappings: REserveConfiguration['mappings'] = isWebappHasResources
    ? [
        {
          method: 'GET,HEAD',
          match: resourcesMatch,
          cwd: webapp,
          file: '$1'
        }
      ]
    : [];

  return {
    port: configuration.port ?? 0,
    mappings: [
      ...libMappings,
      ...webappResourcesMappings,
      ...ui5Mappings,
      ...coverageMappings,
      {
        // Project mapping
        match: /^\/(.*)/,
        cwd: webapp,
        file: '$1'
        // static: !configuration.watch && !configuration.debugDevMode
      },
      {
        custom: (request) => {
          logger.warn({ source: 'server/unhandled', message: request.url! });
          return 404;
        }
      }
    ]
  };
};
