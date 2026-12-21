import { existsSync } from 'node:fs';
import { copyFile, mkdir, open, readdir, rename } from 'node:fs/promises';
import { join } from 'node:path';

// Adds each whole file of a backup's files that the files' folder lacks, and never replaces or
// removes a file there. Each goes in beside its name as .partial, reaches the disk, and is renamed,
// as the folder storage writes, so a kill leaves the whole file or none under its name.
export async function writeMissingFiles(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });

  const entries = await readdir(from, { withFileTypes: true });

  for (const entry of entries) {
    const target = join(to, entry.name);

    if (!entry.isFile() || entry.name.endsWith('.partial') || existsSync(target)) {
      continue;
    }

    const partial = `${target}.partial`;

    await copyFile(join(from, entry.name), partial);

    const handle = await open(partial, 'r+');

    try {
      await handle.sync();
    } finally {
      await handle.close();
    }

    await rename(partial, target);
  }
}
