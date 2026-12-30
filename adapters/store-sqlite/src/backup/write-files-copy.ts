import { chmod, copyFile, mkdir, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { KeptFile } from '../files-folder/count-missing-files.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { readFileIdentity } from './read-file-identity.ts';
import type { FileIdentity } from './read-file-identity.ts';

// Copies the snapshot's files. A live forget can still remove one while the copy runs.
export async function writeFilesCopy(
  from: string,
  to: string,
  kept: readonly KeptFile[],
  rootKey: FileIdentity,
): Promise<void> {
  await mkdir(to, { mode: 0o700 });
  await chmod(to, 0o700);

  const names = new Set(kept.map((file) => file.name));

  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.endsWith('.partial') || !names.has(entry.name)) {
      continue;
    }

    const identity = await readFileIdentity(join(from, entry.name));

    if (identity === null || (identity.dev === rootKey.dev && identity.ino === rootKey.ino)) {
      continue;
    }

    const copied = await writeFileCopy(join(from, entry.name), join(to, entry.name));

    if (copied === 'copied') {
      const file = await open(join(to, entry.name), 'r');

      try {
        await file.chmod(0o600);
        await file.sync();
      } finally {
        await file.close();
      }
    }
  }

  await writeFolderFlushed(to);
}

async function writeFileCopy(from: string, to: string): Promise<'copied' | 'gone'> {
  try {
    await copyFile(from, to);

    return 'copied';
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return 'gone';
    }

    throw error;
  }
}
