import { logger } from '../platform/index.js';
import { Npm } from '../Npm.js';
import type { Configuration } from '../configuration/Configuration.js';

// eslint-disable-next-line no-control-regex, unicorn/prefer-unicode-code-point-escapes -- control char \x1b is intentional for matching ANSI SGR sequences
const ANSI_ESCAPE_PATTERN = /\x1B\[[0-9;]*m/g;

export type LoglevelRoot = {
  methodFactory: (methodName: string, logLevel: number, loggerName: string) => (...arguments_: unknown[]) => void;
  getLevel(): number;
  setLevel(level: number): void;
  getLoggers(): Record<string, LoglevelRoot>;
};

const patchedFactory =
  (methodName: string, _logLevel: number, _loggerName: string) =>
  (...arguments_: unknown[]) => {
    const message = arguments_.map(String).join(' ').replaceAll(ANSI_ESCAPE_PATTERN, '').trim();
    if (!message) return;
    if (methodName === 'error') logger.error({ source: 'webdriverio', message });
    else if (methodName === 'warn') logger.warn({ source: 'webdriverio', message });
    else logger.debug({ source: 'webdriverio', message });
  };

export function patchLoglevelRoot(loglevelRoot: LoglevelRoot): void {
  loglevelRoot.methodFactory = patchedFactory;
  loglevelRoot.setLevel(loglevelRoot.getLevel());
  for (const instance of Object.values(loglevelRoot.getLoggers())) {
    instance.methodFactory = patchedFactory;
    instance.setLevel(instance.getLevel());
  }
}

let patchJob: Promise<void> | undefined;

// loglevel must be patched before webdriverio is imported: @wdio/logger captures
// loglevel.methodFactory at module-load time as `originalFactory`, so any patch
// applied after the import is invisible to the wdio logging chain.
// The promise singleton prevents concurrent callers from re-patching after
// @wdio/logger is already loaded, which would overwrite its enhanced logger chain.
export async function ensureLoglevelPatched(configuration: Configuration): Promise<void> {
  if (!patchJob) {
    patchJob = (async () => {
      const loglevelModule = await Npm.import(configuration, 'loglevel');
      patchLoglevelRoot((loglevelModule as { default: LoglevelRoot }).default);
    })();
  }
  return patchJob;
}
