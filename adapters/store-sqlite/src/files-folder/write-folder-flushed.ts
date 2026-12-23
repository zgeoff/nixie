import { open } from 'node:fs/promises';

// Resolves once the names in the folder are on the disk. A file's own flush keeps its bytes there,
// and a power cut can still lose the name that a rename or a mkdir gave.
export async function writeFolderFlushed(path: string): Promise<void> {
  const handle = await open(path, 'r');

  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
