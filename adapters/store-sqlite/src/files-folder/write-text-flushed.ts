import { open, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { writeFolderFlushed } from './write-folder-flushed.ts';

// Resolves once the whole text is on the disk under its name. A reader finds the old text or the new
// one, and never half of either.
export async function writeTextFlushed(path: string, text: string): Promise<void> {
  const partial = `${path}.partial`;

  const handle = await open(partial, 'w', 0o600);

  try {
    await handle.writeFile(text);
    await handle.sync();
  } finally {
    await handle.close();
  }

  await rename(partial, path);
  await writeFolderFlushed(dirname(path));
}
