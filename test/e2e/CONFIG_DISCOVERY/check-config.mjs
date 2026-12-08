import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Validates that the resolved configuration dumped by `--dump-config` (written to
// <reportDir>/dump-config.json) was merged from the auto-discovered ui5-test-runner.json,
// i.e. that default config discovery works when no --config is provided.
const [, , dumpPath, expectedPageTimeout] = process.argv;
assert.ok(dumpPath, 'Usage: check-config.mjs <dump-config.json> <expectedPageTimeout>');

const configuration = JSON.parse(await readFile(dumpPath, 'utf8'));

assert.strictEqual(
  configuration.pageTimeout,
  Number(expectedPageTimeout),
  `pageTimeout should be ${expectedPageTimeout} (merged from the auto-discovered ui5-test-runner.json), got ${configuration.pageTimeout}`
);

assert.match(
  configuration.config.replaceAll('\\', '/'),
  /CONFIG_DISCOVERY\/ui5-test-runner\.json$/,
  `config should resolve to the auto-discovered file, got ${configuration.config}`
);

console.log(`✅ default config discovery: pageTimeout=${configuration.pageTimeout}`);
