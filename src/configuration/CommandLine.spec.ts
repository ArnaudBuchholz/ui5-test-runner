import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CommandLine } from './CommandLine.js';
import type { CommandLineConfiguration } from './CommandLine.js';
import { OptionValidationError } from './OptionValidationError.js';
import { ConfigurationValidator } from './ConfigurationValidator.js';
import type { Configuration } from './Configuration.js';

const CWD = '/usr/test';

const validateConfiguration = vi
  .spyOn(ConfigurationValidator, 'validate')
  .mockImplementation((configuration) => Promise.resolve(configuration as Configuration));

beforeEach(() => {
  validateConfiguration.mockClear();
});

it('forwards partial config to ConfigurationValidator', async () => {
  await CommandLine.buildConfigurationFrom(CWD, []);
  expect(validateConfiguration).toHaveBeenCalled();
});

it('returns the result of finalizeConfig', async () => {
  const uniqueObject = { uid: Date.now() } as unknown as Configuration;
  validateConfiguration.mockResolvedValueOnce(uniqueObject);
  const result = await CommandLine.buildConfigurationFrom(CWD, []);
  expect(result).toStrictEqual(uniqueObject);
});

it('puts cwd in the prototype chain', async () => {
  const configuration = await CommandLine.buildConfigurationFrom(CWD, []);
  expect(configuration.cwd).toStrictEqual(CWD);
});

it('fails on unknown long option', async () => {
  await expect(CommandLine.buildConfigurationFrom(CWD, ['--unknown'])).rejects.toThrow('Unknown option unknown');
});

const testCases: {
  label: string;
  args: string[];
  expected:
    | Omit<CommandLineConfiguration, 'errors'>
    | { error: string; option: string }
    | { errors: { message: string; option: string }[] };
}[] = [
  {
    label: 'allows the use of --cwd',
    args: ['--cwd', './sub'],
    expected: {
      cwd: './sub'
    }
  },
  {
    label: 'sets boolean option',
    args: ['--help'],
    expected: {
      help: true
    }
  },
  {
    label: 'sets boolean option (with value)',
    args: ['--help', 'true'],
    expected: {
      help: 'true'
    }
  },
  {
    label: 'sets boolean option (with value)',
    args: ['--help', 'false'],
    expected: {
      help: 'false'
    }
  },
  {
    label: 'sets multiple option (long name)',
    args: ['--url', 'a', 'b'],
    expected: {
      url: ['a', 'b']
    }
  },
  {
    label: 'sets multiple option (short name)',
    args: ['-u', 'a', 'b'],
    expected: {
      url: ['a', 'b']
    }
  },
  {
    label: 'ignores multiple option when no value is passed',
    args: ['--url'],
    expected: {}
  },
  {
    label: 'supports more than one declaration of multiple option',
    args: ['-u', 'a', '--url', 'b'],
    expected: {
      url: ['a', 'b']
    }
  },
  {
    label: 'translates option names from lowerCamelCase to kebabCase',
    args: ['--report-dir', 'overridden'],
    expected: {
      reportDir: 'overridden'
    }
  },
  {
    label: 'treats a negative integer as a value, not an option',
    args: ['--page-timeout', '-42'],
    expected: {
      pageTimeout: '-42'
    }
  },
  {
    label: 'treats a negative decimal as a value, not an option',
    args: ['--page-timeout', '-3.5'],
    expected: {
      pageTimeout: '-3.5'
    }
  },
  {
    label: 'treats a leading-dot negative decimal as a value, not an option',
    args: ['--page-timeout', '-.5'],
    expected: {
      pageTimeout: '-.5'
    }
  },
  {
    label: 'captures negative numbers for multiple options',
    args: ['--url', '-1', '-2'],
    expected: {
      url: ['-1', '-2']
    }
  },
  {
    label: 'still treats a non-numeric dash token as an option (missing value)',
    args: ['--page-timeout', '--url', 'a'],
    expected: {
      error: 'Missing value for pageTimeout',
      option: 'pageTimeout'
    }
  },
  {
    label: 'fails if a string option does not receive a value',
    args: ['--cwd', '--url', 'a'],
    expected: {
      error: 'Missing value for cwd',
      option: 'cwd'
    }
  },
  {
    label: 'fails if a non boolean option does not receive a value',
    args: ['--page-timeout', '--url', 'a'],
    expected: {
      error: 'Missing value for pageTimeout',
      option: 'pageTimeout'
    }
  },
  {
    label: 'accepts --ui5 as a URL',
    args: ['--ui5', 'https://ui5.sap.com/1.120.0'],
    expected: { ui5: 'https://ui5.sap.com/1.120.0' }
  },
  {
    label: 'accepts --ui5 as a version string',
    args: ['--ui5', '1.120.0'],
    expected: { ui5: '1.120.0' }
  },
  {
    label: 'accepts --use-pom and --maven-url together',
    args: ['--use-pom', '--maven-url', 'https://repo.example.com/nexus'],
    expected: { usePom: true, mavenUrl: 'https://repo.example.com/nexus' }
  },
  {
    label: 'accepts --ui5-cdn-url',
    args: ['--ui5-cdn-url', 'https://my-mirror.internal/sapui5-rt-{version}.zip'],
    expected: { ui5CdnUrl: 'https://my-mirror.internal/sapui5-rt-{version}.zip' }
  },
  {
    label: 'aggregate the errors',
    args: ['--page-timeout', '--cwd', '--url', 'a'],
    expected: {
      errors: [
        {
          message: 'Missing value for pageTimeout',
          option: 'pageTimeout'
        },
        {
          message: 'Missing value for cwd',
          option: 'cwd'
        }
      ]
    }
  }
];

const expectError = async ({ args, expected }: (typeof testCases)[number]) => {
  expect.assert('error' in expected);
  try {
    await CommandLine.buildConfigurationFrom(CWD, args);
    expect.unreachable();
  } catch (error) {
    expect(error).toBeInstanceOf(OptionValidationError);
    const optionValidationError = error as OptionValidationError;
    expect(optionValidationError.message).toStrictEqual(expected.error);
    expect(optionValidationError.option.name).toStrictEqual(expected.option);
  }
};

const expectErrors = async ({ args, expected }: (typeof testCases)[number]) => {
  expect.assert('errors' in expected);
  try {
    await CommandLine.buildConfigurationFrom(CWD, args);
    expect.unreachable();
  } catch (error) {
    expect(error).toBeInstanceOf(AggregateError);
    if (error instanceof AggregateError) {
      expect(error.errors).toHaveLength(expected.errors.length);
      for (let index = 0; index < expected.errors.length; ++index) {
        const { message, option } = expected.errors[index]!;
        const errorItem = error.errors[index] as Error;
        expect.assert(errorItem instanceof OptionValidationError);
        expect(errorItem.message).toStrictEqual(message);
        expect(errorItem.option.name).toStrictEqual(option);
      }
    }
  }
};

const expectArguments = async ({ args, expected }: (typeof testCases)[number]) => {
  const sources = Object.fromEntries(Object.keys(expected).map((k) => [k, 'cli']));
  const configuration = await CommandLine.buildConfigurationFrom(CWD, args);
  if (!('cwd' in expected)) {
    expect(configuration.cwd).toStrictEqual(CWD);
    expect.assert(!Object.hasOwn(configuration, 'cwd'));
  }
  expect(configuration).toStrictEqual(
    Object.assign(
      {
        sources
      },
      expected
    )
  );
};

for (const testCase of testCases) {
  const { label, expected } = testCase;
  it(label, async () => {
    if ('error' in expected) {
      await expectError(testCase);
    } else if ('errors' in expected) {
      await expectErrors(testCase);
    } else {
      await expectArguments(testCase);
    }
  });
}

describe('positional arguments', () => {
  it('recognizes URLs', async () => {
    await expect(CommandLine.buildConfigurationFrom(CWD, ['https://server.domain/path'])).resolves.toStrictEqual({
      sources: { url: 'cli' },
      url: ['https://server.domain/path']
    });
  });

  const shortcuts = ['version', 'help'];
  for (const shortcut of shortcuts) {
    it(`provides shortcut for ${shortcut}`, async () => {
      await expect(CommandLine.buildConfigurationFrom(CWD, [shortcut])).resolves.toStrictEqual({
        sources: { [shortcut]: 'cli' },
        [shortcut]: true
      });
    });
  }

  it('fails with a specific error otherwise', async () => {
    try {
      await CommandLine.buildConfigurationFrom(CWD, ['unknown']);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(OptionValidationError);
      const optionValidationError = error as OptionValidationError;
      expect(optionValidationError.message).toStrictEqual('Unable to process: unknown');
      expect(optionValidationError.option.name).toStrictEqual('positional');
    }
  });
});

describe('handling ConfigurationValidator error(s)', () => {
  it('returns ConfigurationValidator error', async () => {
    const validationError = new Error('error');
    validateConfiguration.mockRejectedValueOnce(validationError);
    try {
      await CommandLine.buildConfigurationFrom(CWD, []);
      expect.unreachable();
    } catch (error) {
      expect(error).toStrictEqual(error);
    }
  });

  it('returns ConfigurationValidator errors', async () => {
    const aggregatedValidationErrors = new AggregateError([new Error('error1'), new Error('error2')], 'message');
    validateConfiguration.mockRejectedValueOnce(aggregatedValidationErrors);
    try {
      await CommandLine.buildConfigurationFrom(CWD, []);
      expect.unreachable();
    } catch (error) {
      expect(error).toStrictEqual(aggregatedValidationErrors);
    }
  });

  it('aggregates ConfigurationValidator error', async () => {
    const validationError = new Error('error');
    validateConfiguration.mockRejectedValueOnce(validationError);
    try {
      await CommandLine.buildConfigurationFrom(CWD, ['--cwd', '--url']);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);
      if (error instanceof AggregateError) {
        expect(error.errors).toHaveLength(2);
        expect(error.errors[1]).toStrictEqual(validationError);
      }
    }
  });

  it('aggregates ConfigurationValidator errors', async () => {
    const aggregatedValidationErrors = new AggregateError([new Error('error1'), new Error('error2')], 'message');
    validateConfiguration.mockRejectedValueOnce(aggregatedValidationErrors);
    try {
      await CommandLine.buildConfigurationFrom(CWD, ['--cwd', '--url']);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);
      if (error instanceof AggregateError) {
        expect(error.errors).toHaveLength(3);
        expect(error.errors[1]).toStrictEqual(aggregatedValidationErrors.errors[0]);
        expect(error.errors[2]).toStrictEqual(aggregatedValidationErrors.errors[1]);
      }
    }
  });
});
