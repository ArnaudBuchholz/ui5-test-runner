import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FileSystem } from '../../platform/FileSystem.js';
import { ZLib } from '../../platform/ZLib.js';
import { extractZip } from './unzip.js';

function makeZipBuffer(
  entries: Array<{ name: string; data: Buffer; method?: 0 | 8; uncompressedSize?: number }>
): Buffer<ArrayBuffer> {
  const parts: Buffer[] = [];
  for (const { name, data, method = 0, uncompressedSize = data.length } of entries) {
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04_03_4b_50, 0);
    header.writeUInt16LE(method, 8);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(uncompressedSize, 22);
    header.writeUInt16LE(name.length, 26);
    parts.push(header, Buffer.from(name), data);
  }
  return Buffer.concat(parts);
}

beforeEach(() => vi.clearAllMocks());

describe('extractZip', () => {
  it('extracts a deflated entry to destDir/filename', async () => {
    const compressedData = Buffer.from('fake-compressed');
    const content = Buffer.from('hello world');
    vi.mocked(ZLib.inflateRawSync).mockReturnValue(content);
    const zip = makeZipBuffer([
      { name: 'file.txt', data: compressedData, method: 8, uncompressedSize: content.length }
    ]);
    vi.mocked(FileSystem.readFile).mockResolvedValue(zip);
    vi.mocked(FileSystem.mkdir).mockResolvedValue(undefined);
    vi.mocked(FileSystem.writeFile).mockResolvedValue(undefined);
    await extractZip('/zip.zip', '/dest');
    expect(FileSystem.writeFile).toHaveBeenCalledWith('/dest/file.txt', content);
  });

  it('extracts a stored entry (method 0) correctly', async () => {
    const content = Buffer.from('stored content');
    const zip = makeZipBuffer([{ name: 'stored.txt', data: content }]);
    vi.mocked(FileSystem.readFile).mockResolvedValue(zip);
    vi.mocked(FileSystem.mkdir).mockResolvedValue(undefined);
    vi.mocked(FileSystem.writeFile).mockResolvedValue(undefined);
    await extractZip('/zip.zip', '/dest');
    expect(FileSystem.writeFile).toHaveBeenCalledWith('/dest/stored.txt', content);
  });

  it('skips directory entries (filename ending with /)', async () => {
    const zip = makeZipBuffer([{ name: 'subdir/', data: Buffer.alloc(0) }]);
    vi.mocked(FileSystem.readFile).mockResolvedValue(zip);
    await extractZip('/zip.zip', '/dest');
    expect(FileSystem.writeFile).not.toHaveBeenCalled();
  });

  it('creates intermediate directories for nested paths', async () => {
    const content = Buffer.from('nested');
    const zip = makeZipBuffer([{ name: 'a/b/file.txt', data: content }]);
    vi.mocked(FileSystem.readFile).mockResolvedValue(zip);
    vi.mocked(FileSystem.mkdir).mockResolvedValue(undefined);
    vi.mocked(FileSystem.writeFile).mockResolvedValue(undefined);
    await extractZip('/zip.zip', '/dest');
    expect(FileSystem.mkdir).toHaveBeenCalledWith('/dest/a/b', { recursive: true });
  });

  it('throws on unsupported compression method', async () => {
    const data = Buffer.from('x');
    const zip = makeZipBuffer([{ name: 'file.txt', data }]);
    zip.writeUInt16LE(1, 8);
    vi.mocked(FileSystem.readFile).mockResolvedValue(zip);
    vi.mocked(FileSystem.mkdir).mockResolvedValue(undefined);
    await expect(extractZip('/zip.zip', '/dest')).rejects.toThrow('Unsupported compression method: 1');
  });

  it('rejects path-traversal entries (filename contains ../)', async () => {
    const zip = makeZipBuffer([{ name: '../evil.ts', data: Buffer.from('x') }]);
    vi.mocked(FileSystem.readFile).mockResolvedValue(zip);
    await expect(extractZip('/zip.zip', '/dest')).rejects.toThrow();
  });
});
