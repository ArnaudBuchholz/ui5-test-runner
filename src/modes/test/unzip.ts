import { FileSystem } from '../../platform/FileSystem.js';
import { ZLib } from '../../platform/ZLib.js';
import { Path } from '../../platform/Path.js';

export async function extractZip(zipPath: string, destinationDirectory: string): Promise<void> {
  const buffer = await FileSystem.readFile(zipPath);
  let offset = 0;
  while (offset + 4 <= buffer.length && buffer.readUInt32LE(offset) === 0x04_03_4b_50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const filename = buffer.subarray(offset + 30, offset + 30 + nameLength).toString();
    const dataStart = offset + 30 + nameLength + extraLength;
    const compressedData = buffer.subarray(dataStart, dataStart + compressedSize);
    offset = dataStart + compressedSize;
    if (filename.endsWith('/')) {
      continue;
    }
    const destinationPath = Path.join(destinationDirectory, filename);
    if (!destinationPath.startsWith(destinationDirectory + '/')) {
      throw new Error(`Path traversal detected: ${filename}`);
    }
    await FileSystem.mkdir(Path.dirname(destinationPath), { recursive: true });
    if (method !== 0 && method !== 8) {
      throw new Error(`Unsupported compression method: ${method}`);
    }
    const data = method === 0 ? Buffer.from(compressedData) : ZLib.inflateRawSync(compressedData);
    await FileSystem.writeFile(destinationPath, data);
  }
}
