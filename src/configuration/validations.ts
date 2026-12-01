/*
 * This file is generated from the option documentation in docs/options/*.md.
 * Do NOT edit it by hand — run `make options` to regenerate it.
 */
import { punyexpr } from 'punyexpr';
import type { Configuration } from './Configuration.js';
import { indexedOptions } from './indexedOptions.js';
import { OptionValidationError } from './OptionValidationError.js';

export const validations: Array<(configuration: Configuration) => void> = [
  (configuration) => {
    if (Object.hasOwn(configuration, 'browser')) {
      if (!punyexpr("(driver !== 'puppeteer' || browser === 'chrome' || browser === 'firefox')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.browser,
          'browser is not supported by puppeteer (chrome, firefox)'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'browser')) {
      if (
        !punyexpr(
          "(driver !== 'playwright' || browser === 'chromium' || browser === 'firefox' || browser === 'webkit')"
        )(configuration)
      ) {
        throw OptionValidationError.createValidationError(
          indexedOptions.browser,
          'browser is not supported by playwright (chromium, firefox, webkit)'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'browser')) {
      if (
        !punyexpr(
          "(driver !== 'webdriverio' || browser === 'chrome' || browser === 'firefox' || browser === 'edge' || browser === 'safari')"
        )(configuration)
      ) {
        throw OptionValidationError.createValidationError(
          indexedOptions.browser,
          'browser is not supported by webdriverio (chrome, firefox, edge, safari)'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'browser')) {
      if (
        !punyexpr(
          "(driver !== 'selenium-webdriver' || browser === 'chrome' || browser === 'firefox' || browser === 'edge' || browser === 'safari')"
        )(configuration)
      ) {
        throw OptionValidationError.createValidationError(
          indexedOptions.browser,
          'browser is not supported by selenium-webdriver (chrome, firefox, edge, safari)'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'browserBasicAuthPassword')) {
      if (!punyexpr("(driver === 'puppeteer' || driver === 'playwright')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.browserBasicAuthPassword,
          'browserBasicAuthPassword is only supported with puppeteer and playwright drivers'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'browserBasicAuthPassword')) {
      if (!punyexpr('(browserBasicAuthUsername !== undefined)')(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.browserBasicAuthPassword,
          'browserBasicAuthPassword requires browserBasicAuthUsername'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'browserBasicAuthUsername')) {
      if (!punyexpr("(driver === 'puppeteer' || driver === 'playwright')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.browserBasicAuthUsername,
          'browserBasicAuthUsername is only supported with puppeteer and playwright drivers'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'browserBasicAuthUsername')) {
      if (!punyexpr('(browserBasicAuthPassword !== undefined)')(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.browserBasicAuthUsername,
          'browserBasicAuthUsername requires browserBasicAuthPassword'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'browserDevice')) {
      if (!punyexpr("(driver === 'puppeteer')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.browserDevice,
          'browserDevice is only supported with the puppeteer driver'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'browserDevice')) {
      if (!punyexpr("(browser === undefined || browser === 'chrome')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.browserDevice,
          'browserDevice requires the chrome browser'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'coverage')) {
      if (!punyexpr("(!coverage || webapp !== '' || coverageSourceDir !== '')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.coverage,
          'at least one of webapp or coverageSourceDir must be set'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'debugMcpLocalDocs')) {
      if (!punyexpr("(!debugMcpLocalDocs || mode === 'mcp')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.debugMcpLocalDocs,
          'this option requires --mcp'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'dumpConfig')) {
      if (!punyexpr("(mode === 'dumpConfig')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.dumpConfig,
          'this option cannot be combined with other mode options'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'help')) {
      if (!punyexpr("(mode === 'help')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.help,
          'this option cannot be combined with other mode options'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'httpProxy')) {
      if (!punyexpr("(driver !== 'puppeteer' || browser !== 'firefox')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.httpProxy,
          'httpProxy is not supported with puppeteer + firefox'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'isolation')) {
      if (!punyexpr("(isolation !== 'context' || driver === 'puppeteer' || driver === 'playwright')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.isolation,
          "isolation 'context' is supported by puppeteer and playwright only"
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'log')) {
      if (!punyexpr("(mode === 'log')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.log,
          'this option cannot be combined with other mode options'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'logDump')) {
      if (!punyexpr('(log !== undefined)')(configuration)) {
        throw OptionValidationError.createValidationError(indexedOptions.logDump, 'requires log');
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'logFilter')) {
      if (!punyexpr('(log !== undefined) && (logDump !== undefined)')(configuration)) {
        throw OptionValidationError.createValidationError(indexedOptions.logFilter, 'requires log and logDump');
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'mcp')) {
      if (!punyexpr("(mode === 'mcp')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.mcp,
          'this option cannot be combined with other mode options'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'startTimeout')) {
      if (!punyexpr('(start !== undefined) && (startWaitUrl !== undefined)')(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.startTimeout,
          'requires start and startWaitUrl'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'startWaitMethod')) {
      if (!punyexpr('(start !== undefined) && (startWaitUrl !== undefined)')(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.startWaitMethod,
          'requires start and startWaitUrl'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'startWaitUrl')) {
      if (!punyexpr('(start !== undefined)')(configuration)) {
        throw OptionValidationError.createValidationError(indexedOptions.startWaitUrl, 'requires start');
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'version')) {
      if (!punyexpr("(mode === 'version')")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.version,
          'this option cannot be combined with other mode options'
        );
      }
    }
  },
  (configuration) => {
    if (Object.hasOwn(configuration, 'watch')) {
      if (!punyexpr("(!watch || (mode === 'mcp' && debugMcpLocalDocs))")(configuration)) {
        throw OptionValidationError.createValidationError(
          indexedOptions.watch,
          'this option is valid only for --mcp with --debug-mcp-local-docs'
        );
      }
    }
  }
];
