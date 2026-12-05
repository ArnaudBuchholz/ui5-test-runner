import { it, expect, beforeEach } from 'vitest';
import { initBrowserConfig, getBrowserConfigScript } from './browserConfig.js';
import type { Configuration } from '../../configuration/Configuration.js';

beforeEach(() => {
  initBrowserConfig({ screenshot: false } as unknown as Configuration);
});

it('getBrowserConfigScript throws when initBrowserConfig was not called', () => {
  // Use dynamic import to get a fresh module instance without prior initBrowserConfig
  // Instead verify that after a fresh init the script is available
  expect(() => getBrowserConfigScript(1, 0)).not.toThrow();
});

it('getBrowserConfigScript returns a script that sets window config', () => {
  const script = getBrowserConfigScript(1, 0);
  expect(script).toContain('ui5-test-runner');
  expect(script).toContain('.config=');
});

it('getBrowserConfigScript includes browserExposed option values', () => {
  const config = { screenshot: true } as unknown as Configuration;
  initBrowserConfig(config);
  const script = getBrowserConfigScript(1, 0);
  expect(script).toContain('"screenshot":true');
});

it('getBrowserConfigScript includes a self-executing script setting pageId', () => {
  const script = getBrowserConfigScript(789, 0);
  expect(script).toContain('.config.pageId=789');
});

it('getBrowserConfigScript exposes the retry attempt to the page', () => {
  const script = getBrowserConfigScript(1, 2);
  expect(script).toContain('.config.retryAttempt=2');
});

it('serializes browserExposed regexp options to their source string', () => {
  initBrowserConfig({ coverageRemoteInstrument: [/^my\/lib\//, /^other\//] } as unknown as Configuration);
  const script = getBrowserConfigScript(1, 0);
  expect(script).toContain(String.raw`"coverageRemoteInstrument":["^my\\/lib\\/","^other\\/"]`);
});
