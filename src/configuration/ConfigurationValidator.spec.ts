import { it, expect, describe, vi, beforeEach, afterEach } from 'vitest';
import { ConfigurationValidator } from './ConfigurationValidator.js';
import { OptionValidationError } from './OptionValidationError.js';
import { indexedOptions } from './indexedOptions.js';
import { validators } from './validators/index.js';
import type { Option, OptionType } from './Option.js';
import { defaults } from './options.js';
import type { Configuration } from './Configuration.js';
import { Modes } from '../modes/Modes.js';
import type { OptionValidator } from './validators/OptionValidator.js';
import { FileSystem, Host } from '../platform/index.js';
import { fsEntry } from './validators/fsEntry.js';
import { MOCK_CWD } from '../platform/mock.js';

const PASS_THROUGH = (option: Option, value: unknown) => value;

for (const key of Object.keys(validators)) {
  validators[key as OptionType] = vi.fn(PASS_THROUGH) as OptionValidator<OptionType>;
}

const CONFIG_FILE_PATH = '/project/ui5-test-runner.json' as const;
const CONFIG_FILE_DIR = '/project' as const;

describe('defaults', () => {
  it('adds defaults', async () => {
    const configuration = await ConfigurationValidator.validate({});
    expect(configuration.cwd).not.toBeUndefined();
  });

  it('can dump defaults using JSON.stringify', async () => {
    const configuration = await ConfigurationValidator.validate({});
    expect(JSON.stringify(configuration, ['cwd'])).toContain('"cwd":');
  });

  it('does not expose it as own property', async () => {
    const configuration = await ConfigurationValidator.validate({});
    expect(Object.hasOwnProperty.call(configuration, 'parallel')).toStrictEqual(false);
  });

  it('allows override', async () => {
    const configuration = await ConfigurationValidator.validate({ cwd: '/test/user' });
    expect(configuration.cwd).toStrictEqual('/test/user');
  });

  it('knows if overridden using Object.hasOwnProperty', async () => {
    const configuration = await ConfigurationValidator.validate({ cwd: '/test/user' });
    expect(Object.hasOwnProperty.call(configuration, 'cwd')).toStrictEqual(true);
  });
});

describe('batch report directory', () => {
  const environmentKey = 'UI5TR_BATCH_REPORT_DIR';
  const originalValue = Host.env[environmentKey];

  afterEach(() => {
    if (originalValue === undefined) {
      delete Host.env[environmentKey];
    } else {
      Host.env[environmentKey] = originalValue;
    }
    vi.mocked(FileSystem.readFile).mockReset();
  });

  it('uses the batch report directory when the child does not configure one', async () => {
    Host.env[environmentKey] = '/parent/report/item';

    const configuration = await ConfigurationValidator.validate({});

    expect(configuration.reportDir).toBe('/parent/report/item');
  });

  it('preserves a report directory configured by the child', async () => {
    Host.env[environmentKey] = '/parent/report/item';
    vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ reportDir: '/child/report' }));

    const configuration = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });

    expect(configuration.reportDir).toBe('/child/report');
  });
});

describe('validation', () => {
  it('rejects the configuration if it contains an unknown key', async () => {
    await expect(ConfigurationValidator.validate({ unknown: 1 })).rejects.toThrow(
      OptionValidationError.createUnknown('unknown')
    );
  });

  it('rejects the configuration if it contains several unknown keys', async () => {
    await expect(ConfigurationValidator.validate({ unknown: 1, unknown2: 2 })).rejects.toThrow(
      new AggregateError(
        [OptionValidationError.createUnknown('unknown'), OptionValidationError.createUnknown('unknown2')],
        'Unknown keys'
      )
    );
  });

  it('rejects short option name', async () => {
    await expect(ConfigurationValidator.validate({ c: '/test/user' })).rejects.toThrow(
      OptionValidationError.createShortName(indexedOptions.cwd)
    );
  });

  it('rejects kebab-case option name', async () => {
    await expect(ConfigurationValidator.validate({ 'page-timeout': 10 })).rejects.toThrow(
      OptionValidationError.createKebabCase(indexedOptions.pageTimeout)
    );
  });

  it('calls the corresponding option validator', async () => {
    await ConfigurationValidator.validate({ cwd: '/test/user', pageTimeout: 10 });
    expect(validators['fs-entry']).toHaveBeenCalledWith(indexedOptions.cwd, '/test/user', expect.any(Object));
    expect(validators.timeout).toHaveBeenCalledWith(indexedOptions.pageTimeout, 10, expect.any(Object));
  });

  it('calls the corresponding validator (multiple)', async () => {
    await ConfigurationValidator.validate({
      cwd: '/test/user',
      url: ['http://localhost:8080', 'http://localhost:8081']
    });
    expect(validators.url).toHaveBeenCalledWith(indexedOptions.url, 'http://localhost:8080', expect.any(Object));
    expect(validators.url).toHaveBeenCalledWith(indexedOptions.url, 'http://localhost:8081', expect.any(Object));
  });

  it('converts the unique multiple value into an array', async () => {
    const validated = await ConfigurationValidator.validate({
      cwd: '/test/user',
      url: 'http://localhost:8080'
    });
    expect(validators.url).toHaveBeenCalledWith(indexedOptions.url, 'http://localhost:8080', expect.any(Object));
    expect(validated.url).toStrictEqual(['http://localhost:8080']);
  });

  it.skip('may return multiple errors');
});

describe('cross-option validation', () => {
  it('does not throw when a validated option is not set', async () => {
    await expect(ConfigurationValidator.validate({})).resolves.not.toThrow();
  });

  it('does not throw when conditions are met', async () => {
    await expect(
      ConfigurationValidator.validate({ startWaitUrl: 'http://localhost:8080', start: 'npm start' })
    ).resolves.not.toThrow();
  });

  it('throws when option is set but condition is not met', async () => {
    let capturedError: unknown;
    try {
      await ConfigurationValidator.validate({ startWaitUrl: 'http://localhost:8080' });
    } catch (error) {
      capturedError = error;
    }
    expect.assert(capturedError instanceof OptionValidationError);
    expect(capturedError.option).toStrictEqual(indexedOptions.startWaitUrl);
    expect(capturedError.message).toStrictEqual('invalid use of startWaitUrl: requires start');
  });

  it('throws when mavenUrl is set without usePom', async () => {
    let capturedError: unknown;
    try {
      await ConfigurationValidator.validate({ mavenUrl: 'https://repo.example.com/nexus' });
    } catch (error) {
      capturedError = error;
    }
    expect.assert(capturedError instanceof OptionValidationError);
    expect(capturedError.option).toStrictEqual(indexedOptions.mavenUrl);
    expect(capturedError.message).toStrictEqual('invalid use of mavenUrl: mavenUrl requires usePom');
  });

  it('throws when usePom is set without mavenUrl', async () => {
    let capturedError: unknown;
    try {
      await ConfigurationValidator.validate({ usePom: true });
    } catch (error) {
      capturedError = error;
    }
    expect.assert(capturedError instanceof OptionValidationError);
    expect(capturedError.option).toStrictEqual(indexedOptions.usePom);
    expect(capturedError.message).toStrictEqual('invalid use of usePom: usePom requires mavenUrl');
  });

  it('throws for the correct option when multiple conditions must hold', async () => {
    let capturedError: unknown;
    try {
      await ConfigurationValidator.validate({ startWaitMethod: 'GET', start: 'npm start' });
    } catch (error) {
      capturedError = error;
    }
    expect.assert(capturedError instanceof OptionValidationError);
    expect(capturedError.option).toStrictEqual(indexedOptions.startWaitMethod);
    expect(capturedError.message).toStrictEqual('invalid use of startWaitMethod: requires start and startWaitUrl');
  });

  describe('browser/driver validation', () => {
    it('passes when browser is chrome with driver puppeteer', async () => {
      await expect(ConfigurationValidator.validate({ browser: 'chrome', driver: 'puppeteer' })).resolves.not.toThrow();
    });

    it('passes when browser is firefox with driver puppeteer', async () => {
      await expect(ConfigurationValidator.validate({ browser: 'firefox', driver: 'puppeteer' })).resolves.not.toThrow();
    });

    it('throws when browser safari is used with driver puppeteer', async () => {
      let capturedError: unknown;
      try {
        await ConfigurationValidator.validate({ browser: 'safari', driver: 'puppeteer' });
      } catch (error) {
        capturedError = error;
      }
      expect.assert(capturedError instanceof OptionValidationError);
      expect(capturedError.option).toStrictEqual(indexedOptions.browser);
      expect(capturedError.message).toStrictEqual(
        'invalid use of browser: browser is not supported by puppeteer (chrome, firefox)'
      );
    });

    it('passes when browser is chromium with driver playwright', async () => {
      await expect(
        ConfigurationValidator.validate({ browser: 'chromium', driver: 'playwright' })
      ).resolves.not.toThrow();
    });

    it('throws when browser chrome is used with driver playwright', async () => {
      let capturedError: unknown;
      try {
        await ConfigurationValidator.validate({ browser: 'chrome', driver: 'playwright' });
      } catch (error) {
        capturedError = error;
      }
      expect.assert(capturedError instanceof OptionValidationError);
      expect(capturedError.option).toStrictEqual(indexedOptions.browser);
      expect(capturedError.message).toStrictEqual(
        'invalid use of browser: browser is not supported by playwright (chromium, firefox, webkit)'
      );
    });

    it('passes when browser is chrome with driver webdriverio', async () => {
      await expect(
        ConfigurationValidator.validate({ browser: 'chrome', driver: 'webdriverio' })
      ).resolves.not.toThrow();
    });

    it('throws when browser chromium is used with driver webdriverio', async () => {
      let capturedError: unknown;
      try {
        await ConfigurationValidator.validate({ browser: 'chromium', driver: 'webdriverio' });
      } catch (error) {
        capturedError = error;
      }
      expect.assert(capturedError instanceof OptionValidationError);
      expect(capturedError.option).toStrictEqual(indexedOptions.browser);
      expect(capturedError.message).toStrictEqual(
        'invalid use of browser: browser is not supported by webdriverio (chrome, firefox, edge, safari)'
      );
    });

    it('passes when browser is chrome with driver selenium-webdriver', async () => {
      await expect(
        ConfigurationValidator.validate({ browser: 'chrome', driver: 'selenium-webdriver' })
      ).resolves.not.toThrow();
    });

    it('throws when browser chromium is used with driver selenium-webdriver', async () => {
      let capturedError: unknown;
      try {
        await ConfigurationValidator.validate({ browser: 'chromium', driver: 'selenium-webdriver' });
      } catch (error) {
        capturedError = error;
      }
      expect.assert(capturedError instanceof OptionValidationError);
      expect(capturedError.option).toStrictEqual(indexedOptions.browser);
      expect(capturedError.message).toStrictEqual(
        'invalid use of browser: browser is not supported by selenium-webdriver (chrome, firefox, edge, safari)'
      );
    });

    it('passes when browser is not set (driver default is used)', async () => {
      await expect(ConfigurationValidator.validate({ driver: 'puppeteer' })).resolves.not.toThrow();
    });

    it('passes when browserDevice uses the default Puppeteer Chrome browser', async () => {
      await expect(
        ConfigurationValidator.validate({ browserDevice: 'iPhone X', driver: 'puppeteer' })
      ).resolves.not.toThrow();
    });

    it('rejects browserDevice when Puppeteer Firefox is selected', async () => {
      await expect(
        ConfigurationValidator.validate({ browserDevice: 'iPhone X', driver: 'puppeteer', browser: 'firefox' })
      ).rejects.toThrow('invalid use of browserDevice: browserDevice requires the chrome browser');
    });
  });

  describe('isolation validation', () => {
    it('passes when isolation context is used with driver puppeteer', async () => {
      await expect(
        ConfigurationValidator.validate({ isolation: 'context', driver: 'puppeteer' })
      ).resolves.not.toThrow();
    });

    it('passes when isolation context is used with driver playwright', async () => {
      await expect(
        ConfigurationValidator.validate({ isolation: 'context', driver: 'playwright' })
      ).resolves.not.toThrow();
    });

    it('passes when isolation none is used with driver selenium-webdriver', async () => {
      await expect(
        ConfigurationValidator.validate({ isolation: 'none', driver: 'selenium-webdriver' })
      ).resolves.not.toThrow();
    });

    it('throws when isolation context is used with driver selenium-webdriver', async () => {
      let capturedError: unknown;
      try {
        await ConfigurationValidator.validate({ isolation: 'context', driver: 'selenium-webdriver' });
      } catch (error) {
        capturedError = error;
      }
      expect.assert(capturedError instanceof OptionValidationError);
      expect(capturedError.option).toStrictEqual(indexedOptions.isolation);
      expect(capturedError.message).toStrictEqual(
        "invalid use of isolation: isolation 'context' is supported by puppeteer and playwright only"
      );
    });

    it('throws when isolation context is used with driver webdriverio', async () => {
      await expect(ConfigurationValidator.validate({ isolation: 'context', driver: 'webdriverio' })).rejects.toThrow(
        "invalid use of isolation: isolation 'context' is supported by puppeteer and playwright only"
      );
    });
  });
});

describe('mode', () => {
  const config = (options: Partial<Configuration>) => Object.assign(Object.create(defaults), options) as Configuration;

  it('sets to remote when url is used', () => {
    expect(ConfigurationValidator.computeMode(config({ url: ['http://localhost:8080'] }))).toBe(Modes.remote);
  });

  it('sets to help when help is used', () => {
    expect(ConfigurationValidator.computeMode(config({ help: true }))).toBe(Modes.help);
  });

  it('sets to log when log is used', () => {
    expect(ConfigurationValidator.computeMode(config({ log: '/usr/abz/file.log.gz' }))).toBe(Modes.log);
  });

  it('sets to version when version is used', () => {
    expect(ConfigurationValidator.computeMode(config({ version: true }))).toBe(Modes.version);
  });

  it('sets to dumpConfig when dumpConfig is used', () => {
    expect(ConfigurationValidator.computeMode(config({ dumpConfig: true }))).toBe(Modes.dumpConfig);
  });

  it('sets to mcp when mcp is used', () => {
    expect(ConfigurationValidator.computeMode(config({ mcp: true }))).toBe(Modes.mcp);
  });

  it('sets to batch when batch is used', () => {
    expect(ConfigurationValidator.computeMode(config({ batch: ['/some/batch.json'] }))).toBe(Modes.batch);
  });

  it('sets to legacy otherwise', () => {
    expect(ConfigurationValidator.computeMode(config({}))).toBe(Modes.legacy);
  });
});

describe('merge (config file loading)', () => {
  beforeEach(() => {
    vi.mocked(FileSystem.readFile).mockReset();
  });

  describe('no-op cases', () => {
    it('skips loading when config is empty string', async () => {
      const result = await ConfigurationValidator.validate({ config: '' });
      expect(FileSystem.readFile).not.toHaveBeenCalled();
      expect(result.pageTimeout).toBeUndefined();
    });
  });

  describe('file reading errors', () => {
    it('throws an OptionValidationError for config when the file cannot be read', async () => {
      vi.mocked(FileSystem.readFile).mockRejectedValue(new Error('ENOENT'));
      let capturedError: unknown;
      try {
        await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
      } catch (error) {
        capturedError = error;
      }
      expect.assert(capturedError instanceof OptionValidationError);
      expect(capturedError.option).toStrictEqual(indexedOptions.config);
      expect(capturedError.message).toContain(`cannot read config file ${CONFIG_FILE_PATH}`);
    });
  });

  describe('parsing errors', () => {
    it('throws an OptionValidationError for config when the file is not valid JSON', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue('not json');
      let capturedError: unknown;
      try {
        await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
      } catch (error) {
        capturedError = error;
      }
      expect.assert(capturedError instanceof OptionValidationError);
      expect(capturedError.option).toStrictEqual(indexedOptions.config);
      expect(capturedError.message).toContain(`config file ${CONFIG_FILE_PATH} is not valid JSON`);
    });

    it('throws an OptionValidationError for config when the file is a JSON array', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue('[]');
      await expect(ConfigurationValidator.validate({ config: CONFIG_FILE_PATH })).rejects.toThrow(
        OptionValidationError.createConfigNotObject(indexedOptions.config, CONFIG_FILE_PATH)
      );
    });

    it('throws an OptionValidationError for config when the file is a JSON scalar', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue('42');
      await expect(ConfigurationValidator.validate({ config: CONFIG_FILE_PATH })).rejects.toThrow(
        OptionValidationError.createConfigNotObject(indexedOptions.config, CONFIG_FILE_PATH)
      );
    });
  });

  describe('key validation', () => {
    it('throws when the config file contains an unknown key', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ unknown: 1 }));
      await expect(ConfigurationValidator.validate({ config: CONFIG_FILE_PATH })).rejects.toThrow(
        OptionValidationError.createUnknown('unknown')
      );
    });

    it('throws when the config file uses a kebab-case key', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ 'page-timeout': 30_000 }));
      await expect(ConfigurationValidator.validate({ config: CONFIG_FILE_PATH })).rejects.toThrow(
        OptionValidationError.createKebabCase(indexedOptions.pageTimeout)
      );
    });

    it('throws when the config file uses a short option name', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ c: '/some/path' }));
      await expect(ConfigurationValidator.validate({ config: CONFIG_FILE_PATH })).rejects.toThrow(
        OptionValidationError.createShortName(indexedOptions.cwd)
      );
    });
  });

  describe('CLI wins (no ! prefix)', () => {
    it('does not override a CLI option with the config file value', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ pageTimeout: 99_000 }));
      const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH, pageTimeout: 30_000 });
      expect(result.pageTimeout).toStrictEqual(30_000);
    });

    it('fills in an option not set on CLI from the config file', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ pageTimeout: 99_000 }));
      const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
      expect(result.pageTimeout).toStrictEqual(99_000);
    });
  });

  describe('! forcing', () => {
    it('overwrites a CLI option when the config file key is forced', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ '!pageTimeout': 99_000 }));
      const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH, pageTimeout: 30_000 });
      expect(result.pageTimeout).toStrictEqual(99_000);
    });

    it('sets a forced option that was not set on CLI', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ '!pageTimeout': 99_000 }));
      const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
      expect(result.pageTimeout).toStrictEqual(99_000);
    });
  });

  describe('cwd for path resolution', () => {
    it('injects the config file directory as cwd for the second validation pass', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ pageTimeout: 5000 }));
      await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
      // The second validate() call must receive cwd = the config file's directory
      expect(validators['fs-entry']).toHaveBeenCalledWith(indexedOptions.cwd, CONFIG_FILE_DIR, expect.any(Object));
    });

    it('uses the absolute cwd from the config file when explicitly set', async () => {
      const customCwd = '/custom/cwd';
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ cwd: customCwd }));
      await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
      expect(validators['fs-entry']).toHaveBeenCalledWith(indexedOptions.cwd, customCwd, expect.any(Object));
    });

    it('resolves a relative cwd in the config file against the config file directory', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ cwd: 'sub/dir' }));
      await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
      expect(validators['fs-entry']).toHaveBeenCalledWith(
        indexedOptions.cwd,
        `${CONFIG_FILE_DIR}/sub/dir`,
        expect.any(Object)
      );
    });

    describe('cwd controls resolution of other fs-entry options', () => {
      const PASS_THROUGH: OptionValidator<OptionType> = (option, value) => value as never;

      beforeEach(() => {
        vi.mocked(validators['fs-entry']).mockImplementation(fsEntry);
        vi.mocked(FileSystem.access).mockResolvedValue(undefined);
        vi.mocked(FileSystem.stat).mockImplementation((path) => {
          const isFile = path === CONFIG_FILE_PATH;
          return Promise.resolve({ isDirectory: () => !isFile, isFile: () => isFile } as Awaited<
            ReturnType<typeof FileSystem.stat>
          >);
        });
      });

      afterEach(() => {
        // @ts-expect-error -- Not able to type it properly
        vi.mocked(validators['fs-entry']).mockImplementation(PASS_THROUGH);
        vi.mocked(FileSystem.access).mockReset();
        vi.mocked(FileSystem.stat).mockReset();
      });

      it('resolves webapp relatively to the config file (cwd remains unchanged because not defined)', async () => {
        vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ webapp: 'src' }));
        const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
        expect(result.cwd).toStrictEqual(MOCK_CWD);
        expect(result.webapp).toStrictEqual(`${CONFIG_FILE_DIR}/src`);
      });

      it('resolves webapp against the absolute cwd set in the config file', async () => {
        const CUSTOM_CWD = '/custom/cwd' as const;
        vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ cwd: CUSTOM_CWD, webapp: 'src' }));
        const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
        expect(result.cwd).toStrictEqual(CUSTOM_CWD);
        expect(result.webapp).toStrictEqual(`${CUSTOM_CWD}/src`);
      });

      it('resolves webapp against the resolved relative cwd from the config file', async () => {
        const RESOLVED_CWD = `${CONFIG_FILE_DIR}/sub/dir` as const;
        vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ cwd: 'sub/dir', webapp: 'src' }));
        const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
        expect(result.cwd).toStrictEqual(RESOLVED_CWD);
        expect(result.webapp).toStrictEqual(`${RESOLVED_CWD}/src`);
      });

      it('resolves the default webapp against the cwd from the config file', async () => {
        const CUSTOM_CWD = '/custom/cwd' as const;
        vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ cwd: CUSTOM_CWD }));
        const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
        expect(result.webapp).toStrictEqual(`${CUSTOM_CWD}/webapp`);
      });
    });
  });

  describe('default discovery (no config option provided)', () => {
    const PASS_THROUGH: OptionValidator<OptionType> = (option, value) => value as never;
    const DEFAULT_CONFIG_PATH = `${MOCK_CWD}/ui5-test-runner.json` as const;

    beforeEach(() => {
      vi.mocked(validators['fs-entry']).mockImplementation(fsEntry);
      vi.mocked(FileSystem.access).mockResolvedValue(undefined);
      vi.mocked(FileSystem.stat).mockImplementation((path) => {
        const isFile = path === DEFAULT_CONFIG_PATH;
        return Promise.resolve({ isDirectory: () => !isFile, isFile: () => isFile } as Awaited<
          ReturnType<typeof FileSystem.stat>
        >);
      });
    });

    afterEach(() => {
      // @ts-expect-error -- Not able to type it properly
      vi.mocked(validators['fs-entry']).mockImplementation(PASS_THROUGH);
      vi.mocked(FileSystem.access).mockReset();
      vi.mocked(FileSystem.stat).mockReset();
    });

    it('loads the default ui5-test-runner.json found in the current working directory', async () => {
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ pageTimeout: 99_000 }));
      const result = await ConfigurationValidator.validate({});
      expect(result.pageTimeout).toStrictEqual(99_000);
    });
  });

  describe('recursive merging', () => {
    it('propagates keys from a nested config file to the top level', async () => {
      const NESTED_CONFIG_PATH = '/project/nested/ui5-test-runner.json' as const;
      // nested file sets pageTimeout
      vi.mocked(FileSystem.readFile).mockImplementation((path) =>
        Promise.resolve(
          JSON.stringify(path === CONFIG_FILE_PATH ? { config: NESTED_CONFIG_PATH } : { pageTimeout: 99_000 })
        )
      );
      const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
      expect(result.pageTimeout).toStrictEqual(99_000);
    });

    it('CLI value wins over a key from a nested config file', async () => {
      const NESTED_CONFIG_PATH = '/project/nested/ui5-test-runner.json' as const;
      vi.mocked(FileSystem.readFile).mockImplementation((path) => {
        return Promise.resolve(
          path === CONFIG_FILE_PATH
            ? (JSON.stringify({ config: NESTED_CONFIG_PATH }) as never)
            : (JSON.stringify({ pageTimeout: 99_000 }) as never)
        );
      });
      const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH, pageTimeout: 30_000 });
      expect(result.pageTimeout).toStrictEqual(30_000);
    });

    it('parent config file value wins over a nested config file value', async () => {
      const NESTED_CONFIG_PATH = '/project/nested/ui5-test-runner.json' as const;
      vi.mocked(FileSystem.readFile).mockImplementation((path) => {
        return Promise.resolve(
          path === CONFIG_FILE_PATH
            ? (JSON.stringify({ pageTimeout: 55_000, config: NESTED_CONFIG_PATH }) as never)
            : (JSON.stringify({ pageTimeout: 99_000 }) as never)
        );
      });
      const result = await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
      expect(result.pageTimeout).toStrictEqual(55_000);
    });
  });

  describe('{{reportDir}} substitution', () => {
    const REPORT_DIR = '/custom/report' as const;

    beforeEach(() => {
      vi.mocked(validators['fs-entry']).mockImplementation(fsEntry);
      vi.mocked(FileSystem.access).mockResolvedValue(undefined);
      vi.mocked(FileSystem.stat).mockResolvedValue({ isDirectory: () => true, isFile: () => false } as Awaited<
        ReturnType<typeof FileSystem.stat>
      >);
    });

    afterEach(() => {
      // @ts-expect-error -- Not able to type it properly
      vi.mocked(validators['fs-entry']).mockImplementation(PASS_THROUGH);
      vi.mocked(FileSystem.access).mockReset();
      vi.mocked(FileSystem.stat).mockReset();
    });

    it('resolves {{reportDir}} relative to the resolved reportDir, ignoring the cwd prefix added in pass 1', async () => {
      const result = await ConfigurationValidator.validate({
        reportDir: REPORT_DIR,
        coverageTempDir: '{{reportDir}}/.nyc_output'
      });
      expect(result.coverageTempDir).toStrictEqual(`${REPORT_DIR}/.nyc_output`);
    });
  });

  describe('depth limit', () => {
    it('throws an OptionValidationError for config when nesting exceeds the maximum depth', async () => {
      // Every read returns a config that points to another config file
      vi.mocked(FileSystem.readFile).mockResolvedValue(JSON.stringify({ config: CONFIG_FILE_PATH }));
      let capturedError: unknown;
      try {
        await ConfigurationValidator.validate({ config: CONFIG_FILE_PATH });
      } catch (error) {
        capturedError = error;
      }
      expect.assert(capturedError instanceof OptionValidationError);
      expect(capturedError.option).toStrictEqual(indexedOptions.config);
      expect(capturedError.message).toContain('config file nesting exceeded maximum depth');
    });
  });
});

describe('llm implies ci and noBanner (example of derivations)', () => {
  it('forces ci and noBanner when llm is set', async () => {
    const configuration = await ConfigurationValidator.validate({ llm: true });
    expect(configuration.ci).toBe(true);
    expect(configuration.noBanner).toBe(true);
  });

  it('overrides an explicit noBanner: false when llm is set', async () => {
    const configuration = await ConfigurationValidator.validate({ llm: true, noBanner: false });
    expect(configuration.noBanner).toBe(true);
  });

  it('leaves ci and noBanner untouched when llm is not set', async () => {
    const configuration = await ConfigurationValidator.validate({ noBanner: false });
    expect(configuration.noBanner).toBe(false);
    expect(configuration.llm).toBeUndefined();
  });
});

describe('startWaitUrl defaults to the first url when start is set (v5 behavior)', () => {
  it('derives startWaitUrl from url[0] when start is set and startWaitUrl is omitted', async () => {
    const configuration = await ConfigurationValidator.validate({
      start: 'ui5 serve',
      url: ['http://localhost:8080/test/testsuite.qunit.html']
    });
    expect(configuration.startWaitUrl).toStrictEqual('http://localhost:8080/test/testsuite.qunit.html');
  });

  it('uses only the first url when several are given', async () => {
    const configuration = await ConfigurationValidator.validate({
      start: 'ui5 serve',
      url: ['http://localhost:8080/a.html', 'http://localhost:8080/b.html']
    });
    expect(configuration.startWaitUrl).toStrictEqual('http://localhost:8080/a.html');
  });

  it('preserves an explicit startWaitUrl', async () => {
    const configuration = await ConfigurationValidator.validate({
      start: 'ui5 serve',
      url: ['http://localhost:8080/a.html'],
      startWaitUrl: 'http://localhost:8080/health'
    });
    expect(configuration.startWaitUrl).toStrictEqual('http://localhost:8080/health');
  });

  it('does not derive startWaitUrl when start is set but no url is given', async () => {
    const configuration = await ConfigurationValidator.validate({ start: 'ui5 serve' });
    expect(configuration.startWaitUrl).toBeUndefined();
  });

  it('does not derive startWaitUrl when start is not set', async () => {
    const configuration = await ConfigurationValidator.validate({
      url: ['http://localhost:8080/a.html']
    });
    expect(configuration.startWaitUrl).toBeUndefined();
  });
});
