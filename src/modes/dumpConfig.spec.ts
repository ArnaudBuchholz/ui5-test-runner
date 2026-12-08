import { it, expect, vi, beforeEach } from 'vitest';
import { dumpConfig } from './dumpConfig.js';
import type { Configuration } from '../configuration/Configuration.js';
import { FileSystem } from '../platform/index.js';
import { Folder } from '../utils/node/Folder.js';
import { start } from '../start.js';
import { end } from '../end.js';

vi.mock('../utils/node/Folder.js', () => ({ Folder: { create: vi.fn() } }));
vi.mock('../start.js', () => ({ start: vi.fn() }));
vi.mock('../end.js', () => ({ end: vi.fn() }));

const REPORT_DIR = '/report';
const makeConfiguration = () => ({ reportDir: REPORT_DIR }) as Configuration;

beforeEach(() => {
  vi.clearAllMocks();
});

it('logs the configuration as formatted JSON', async () => {
  const log = vi.spyOn(console, 'log');
  await dumpConfig(makeConfiguration());
  expect(log).toHaveBeenCalledWith(JSON.stringify(makeConfiguration(), null, 2));
});

it('creates the report folder', async () => {
  await dumpConfig(makeConfiguration());
  expect(Folder.create).toHaveBeenCalledWith(REPORT_DIR);
});

it('writes the resolved configuration to dump-config.json in the report folder', async () => {
  await dumpConfig(makeConfiguration());
  expect(FileSystem.writeFile).toHaveBeenCalledWith(
    '/report/dump-config.json',
    JSON.stringify(makeConfiguration(), null, 2),
    'utf8'
  );
});

it('runs the start command', async () => {
  const configuration = makeConfiguration();
  await dumpConfig(configuration);
  expect(start).toHaveBeenCalledWith(configuration);
});

it('runs the start command before writing the configuration file', async () => {
  const order: string[] = [];
  vi.mocked(start).mockImplementation(() => {
    order.push('start');
    return Promise.resolve(undefined);
  });
  vi.mocked(FileSystem.writeFile).mockImplementation(() => {
    order.push('writeFile');
    return Promise.resolve();
  });
  await dumpConfig(makeConfiguration());
  expect(order).toStrictEqual(['start', 'writeFile']);
});

it('runs the end command', async () => {
  const configuration = makeConfiguration();
  await dumpConfig(configuration);
  expect(end).toHaveBeenCalledWith(configuration);
});
