import { Http } from '../../platform/Http.js';
import { FileSystem } from '../../platform/FileSystem.js';
import { Host } from '../../platform/Host.js';
import { Path } from '../../platform/Path.js';
import type { LibraryMapping } from '../../configuration/Option.js';
import type { Configuration } from '../../configuration/Configuration.js';
import { logger } from '../../platform/logger.js';
import { extractZip } from './unzip.js';

type Dependency = { groupId: string; artifactId: string; version: string };

const parseDependencies = (xml: string): Dependency[] => {
  const dependencies: Dependency[] = [];
  for (const match of xml.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const block = match[1]!;
    const groupIdMatch = /<groupId>(.*?)<\/groupId>/s.exec(block);
    const artifactIdMatch = /<artifactId>(.*?)<\/artifactId>/s.exec(block);
    const versionMatch = /<version>(.*?)<\/version>/s.exec(block);
    if (groupIdMatch && artifactIdMatch && versionMatch) {
      dependencies.push({
        groupId: groupIdMatch[1]!.trim(),
        artifactId: artifactIdMatch[1]!.trim(),
        version: versionMatch[1]!.trim()
      });
    }
  }
  return dependencies;
};

const parseVersions = (xml: string): string[] =>
  Array.from(xml.matchAll(/<version>(.*?)<\/version>/g), (m) => m[1]!.trim());

const parseSnapshotVersion = (xml: string): string => {
  const timestampMatch = /<timestamp>(.*?)<\/timestamp>/.exec(xml);
  const buildNumberMatch = /<buildNumber>(.*?)<\/buildNumber>/.exec(xml);
  if (!timestampMatch || !buildNumberMatch) throw new Error('Invalid snapshot metadata');
  return `${timestampMatch[1]!.trim()}-${buildNumberMatch[1]!.trim()}`;
};

const parseVersion = (v: string): number[] =>
  v
    .replace(/-SNAPSHOT$/, '')
    .split('.')
    .map(Number);

const compareVersions = (a: string, b: string): number => {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let index = 0; index < Math.max(pa.length, pb.length); index++) {
    const diff = (pa[index] ?? 0) - (pb[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

const buildVersionFilter =
  (declared: string) =>
  (candidate: string): boolean =>
    compareVersions(candidate, declared) >= 0;

export async function setupFromPom(configuration: Configuration): Promise<LibraryMapping[]> {
  let pomContent: string;
  try {
    const buffer = await FileSystem.readFile(Path.join(configuration.cwd, 'pom.xml'));
    pomContent = buffer.toString();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      logger.warn({ source: 'setup', message: 'pom.xml not found, skipping lib auto-mapping' });
      return [];
    }
    throw error;
  }

  const dependencies = parseDependencies(pomContent);
  if (dependencies.length === 0) {
    logger.warn({ source: 'setup', message: 'pom.xml has no dependencies, skipping lib auto-mapping' });
    return [];
  }

  const mavenUrl = configuration.mavenUrl as string;
  const mappings: LibraryMapping[] = [];

  for (const { groupId, artifactId, version } of dependencies) {
    const groupPath = groupId.replaceAll('.', '/');
    const metadataXml = await Http.getAsText(`${mavenUrl}/${groupPath}/${artifactId}/maven-metadata.xml`);
    const versions = parseVersions(metadataXml);
    const latestVersion =
      versions.filter(buildVersionFilter(version)).toSorted((a, b) => compareVersions(b, a))[0] ?? version;

    let resolvedVersion: string;
    if (latestVersion.endsWith('-SNAPSHOT')) {
      const snapshotXml = await Http.getAsText(
        `${mavenUrl}/${groupPath}/${artifactId}/${latestVersion}/maven-metadata.xml`
      );
      const baseVersion = latestVersion.replace(/-SNAPSHOT$/, '');
      resolvedVersion = `${baseVersion}-${parseSnapshotVersion(snapshotXml)}`;
    } else {
      resolvedVersion = latestVersion;
    }

    const cacheDirectory = Path.join(Host.homedir(), '.cache', 'ui5-test-runner', 'maven', artifactId, resolvedVersion);

    try {
      await FileSystem.stat(cacheDirectory);
    } catch {
      const zipFileName = `${artifactId}-${resolvedVersion}-sources.zip`;
      const zipPath = Path.join(Host.tmpdir(), zipFileName);
      const zipUrl = `${mavenUrl}/${groupPath}/${artifactId}/${latestVersion}/${zipFileName}`;
      await Http.downloadToFile(zipUrl, zipPath);
      const temporaryDirectory = Path.join(
        Host.tmpdir(),
        'ui5-test-runner-maven-' + artifactId + '-' + resolvedVersion + '-' + Date.now().toString(36)
      );
      await FileSystem.mkdir(temporaryDirectory, { recursive: true });
      try {
        await extractZip(zipPath, temporaryDirectory);
        await FileSystem.rename(temporaryDirectory, cacheDirectory);
      } catch (error) {
        await FileSystem.rm(temporaryDirectory, { recursive: true, force: true });
        throw error;
      }
      await FileSystem.rm(zipPath);
    }

    mappings.push({
      resourcesSubFolder: artifactId.replaceAll('.', '/'),
      sourceFolder: cacheDirectory
    });
  }

  return mappings;
}
