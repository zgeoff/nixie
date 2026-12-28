import { existsSync } from 'node:fs';
import { chmod, copyFile, open, readdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { createFolderFlushed } from '../files-folder/create-folder-flushed.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';

// Adds each whole file of a backup's files that the files' folder lacks, and never replaces or
// removes one there. Each goes in as .partial, reaches the disk and is renamed, so a kill leaves the
// whole file or none under its name. The names are on the disk once this returns.
export async function writeMissingFiles(
  from: string,
  to: string,
  flushFolder: typeof writeFolderFlushed = writeFolderFlushed,
): Promise<void> {
  await createFolderFlushed(to, flushFolder);

  const entries = await readdir(from, { withFileTypes: true });

  for (const entry of entries) {
    const target = join(to, entry.name);

    if (!entry.isFile() || entry.name.endsWith('.partial') || existsSync(target)) {
      continue;
    }

    const partial = `${target}.partial`;

    await copyFile(join(from, entry.name), partial);

    // What carried the backup here can have opened its files to other users.
    await chmod(partial, 0o600);

    const handle = await open(partial, 'r+');

    try {
      await handle.sync();
    } finally {
      await handle.close();
    }

    await rename(partial, target);
  }

  await flushFolder(to);
}
