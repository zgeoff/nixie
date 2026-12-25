import { open } from 'node:fs/promises';

const CHUNK_BYTES = 1024 * 1024;

// Reads the file to its end and keeps none of it, so a disk that can't give a part of it throws.
export async function readEveryByte(path: string): Promise<void> {
  const file = await open(path, 'r');

  try {
    const chunk = new Uint8Array(CHUNK_BYTES);

    let readBytes = CHUNK_BYTES;

    while (readBytes > 0) {
      const read = await file.read(chunk, 0, CHUNK_BYTES);

      readBytes = read.bytesRead;
    }
  } finally {
    await file.close();
  }
}
