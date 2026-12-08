import type { Configuration } from './Configuration.js';
import type { Option, OptionType } from './Option.js';
import { options, defaults } from './options.js';
import { indexedOptions } from './indexedOptions.js';
import { validators } from './validators/index.js';
import { OptionValidationError } from './OptionValidationError.js';
import { validations } from './validations.js';
import { derivations } from './derivations.js';
import { Modes } from '../modes/Modes.js';
import { assert, FileSystem, Host, Path } from '../platform/index.js';

const MAX_CONFIG_DEPTH = 10;

const assertIfConfiguration: (value: object) => asserts value is Configuration = (value) => {
  const errors: OptionValidationError[] = [];
  for (const key of Object.keys(value)) {
    const option = indexedOptions[key];
    if (option) {
      if (key === option.short) {
        errors.push(OptionValidationError.createShortName(option));
      } else if (key !== option.name) {
        errors.push(OptionValidationError.createKebabCase(option));
      }
    } else if (!Host.env['IGNORE_UNKNOWN_OPTION']) {
      errors.push(OptionValidationError.createUnknown(key));
    }
  }
  if (errors.length > 1) {
    throw new AggregateError(errors, 'Unknown keys');
  }
  const [error] = errors;
  if (error) {
    throw error;
  }
};

const callValidator = <T extends OptionType>(option: Option<T>, value: unknown, configuration: Configuration) =>
  validators[option.type](option, value, configuration);

const validateValue = async (option: (typeof options)[number], configuration: Configuration) => {
  const value = configuration[option.name];
  if ('multiple' in option) {
    const validatedValues = [];
    if (Array.isArray(value)) {
      for (const valueItem of value) {
        validatedValues.push(await callValidator(option, valueItem, configuration));
      }
    } else {
      validatedValues.push(await callValidator(option, value, configuration));
    }
    return validatedValues;
  }
  return await callValidator(option, value, configuration);
};

const loadConfigFile = async (configPath: string): Promise<Record<string, unknown>> => {
  let content: string;
  try {
    content = await FileSystem.readFile(configPath, 'utf8');
  } catch (error) {
    throw OptionValidationError.createConfigReadError(indexedOptions.config, configPath, error);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw OptionValidationError.createConfigInvalidJson(indexedOptions.config, configPath, error);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw OptionValidationError.createConfigNotObject(indexedOptions.config, configPath);
  }
  return parsed as Record<string, unknown>;
};

const extractConfigEntries = (parsed: Record<string, unknown>, configDirectory: string) => {
  const forcedKeys = new Set<string>();
  const configFileKeys = new Set<string>();
  const configFileObject: Record<string, unknown> = {};
  for (const [rawKey, value] of Object.entries(parsed)) {
    const key = rawKey.startsWith('!') ? rawKey.slice(1) : rawKey;
    if (rawKey.startsWith('!')) {
      forcedKeys.add(key);
    }
    configFileObject[key] = value;
    configFileKeys.add(key);
  }
  if (configFileKeys.has('cwd') && typeof configFileObject['cwd'] === 'string') {
    const rawCwd = configFileObject['cwd'];
    if (!Path.isAbsolute(rawCwd)) {
      configFileObject['cwd'] = Path.join(configDirectory, rawCwd);
    }
  } else {
    configFileObject['cwd'] = configDirectory;
  }
  return { forcedKeys, configFileKeys, configFileObject };
};

// Replace a `{{token}}` placeholder (used as a path prefix) in every fs-entry option value with the
// given directory, then re-validate. The suffix after the token is joined to `valueToReplace`, so
// `{{token}}/sub` becomes `<valueToReplace>/sub`. Shared by {{reportDir}} and {{tmpDir}}.
const substitutePlaceholder = async (merged: Configuration, searchToken: string, valueToReplace: string) => {
  for (const option of options) {
    if (!(
      option.type === 'fs-entry' &&
      typeof merged[option.name] === 'string' &&
      (merged[option.name] as string).includes(searchToken)
    )) {
      continue;
    }
    const substituted = Path.join(valueToReplace, (merged[option.name] as string).split(searchToken, 2)[1]!);
    Object.assign(merged, { [option.name]: await validateValue(option, { ...merged, [option.name]: substituted }) });
  }
};

const finalizeConfiguration = async (merged: Configuration) => {
  // Defaults are materialized below; capture whether reportDir came from the child first.
  const hasExplicitReportDirectory = Object.hasOwn(merged, 'reportDir');
  for (const option of options) {
    if (!Object.hasOwn(merged, option.name) && merged[option.name] && option.type === 'fs-entry') {
      Object.assign(merged, {
        [option.name]: await validateValue(option, merged)
      });
    }
  }
  const batchReportDirectory = Host.env['UI5TR_BATCH_REPORT_DIR'];
  if (batchReportDirectory && !hasExplicitReportDirectory) {
    const reportDirectoryOption = options.find((option) => option.name === 'reportDir');
    assert(reportDirectoryOption !== undefined);
    Object.assign(merged, {
      reportDir: await validateValue(reportDirectoryOption, { ...merged, reportDir: batchReportDirectory })
    });
  }
  await substitutePlaceholder(merged, '{{reportDir}}', merged.reportDir);
  await substitutePlaceholder(merged, '{{tmpDir}}', Host.tmpdir());
  for (const derive of derivations) {
    derive(merged);
  }
  merged.mode = ConfigurationValidator.computeMode(merged);
  for (const validate of validations) {
    validate(merged);
  }
};

export const ConfigurationValidator = {
  async merge(configuration: Configuration, explicitKeys: Set<string>, depth: number): Promise<Configuration> {
    if (!configuration.config || !Path.isAbsolute(configuration.config)) {
      return configuration;
    }
    if (depth >= MAX_CONFIG_DEPTH) {
      throw OptionValidationError.createConfigNestingDepth(indexedOptions.config, MAX_CONFIG_DEPTH);
    }
    const parsed = await loadConfigFile(configuration.config);
    const configDirectory = Path.dirname(configuration.config);
    const { forcedKeys, configFileKeys, configFileObject } = extractConfigEntries(parsed, configDirectory);
    const fileConfig = await this.validate(configFileObject, depth + 1);
    for (const [key, value] of Object.entries(fileConfig)) {
      if (
        key === 'mode' ||
        key === 'config' ||
        (key === 'cwd' && !configFileKeys.has('cwd')) ||
        (!forcedKeys.has(key) && explicitKeys.has(key))
      ) {
        continue;
      }

      Object.assign(configuration, { [key]: value });
      configuration.sources[key] = 'config';
    }
    return configuration;
  },

  computeMode(configuration: Configuration): Modes {
    if (configuration.help) {
      return Modes.help;
    }
    if (configuration.version) {
      return Modes.version;
    }
    if (configuration.dumpConfig) {
      return Modes.dumpConfig;
    }
    if (configuration.mcp) {
      return Modes.mcp;
    }
    if (configuration.batch) {
      return Modes.batch;
    }
    if (configuration.log) {
      return Modes.log;
    }
    return configuration.url ? Modes.remote : Modes.legacy;
  },

  async validate(configuration: object, depth = 0): Promise<Configuration> {
    const withDefaults = Object.assign(Object.create(defaults), configuration) as object;
    assertIfConfiguration(withDefaults);
    const explicitKeys = new Set(Object.keys(withDefaults));
    for (const option of options) {
      if (Object.hasOwn(withDefaults, option.name)) {
        Object.assign(withDefaults, {
          [option.name]: await validateValue(option, withDefaults)
        });
      }
    }
    if (!Object.hasOwn(withDefaults, 'sources')) {
      Object.assign(withDefaults, { sources: {} });
    }
    if (depth === 0 && !Object.hasOwn(withDefaults, 'config')) {
      const configOption = options.find((option) => option.name === 'config');
      assert(configOption !== undefined);
      Object.assign(withDefaults, { config: await validateValue(configOption, withDefaults) });
    }
    const merged = await this.merge(withDefaults, explicitKeys, depth);
    if (depth === 0) {
      await finalizeConfiguration(merged);
    }
    return merged;
  }
};
