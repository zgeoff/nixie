import { chmod, copyFile, mkdir, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { readFileIdentity } from './read-file-identity.ts';
import type { FileIdentity } from './read-file-identity.ts';

// Copies each whole file of the files' folder into a new folder, but no .partial write, no file a
// forget removes while the copy runs, and never the root key file under any name or hard link,
// because a backup holds no root key.
export async function writeFilesCopy(
  from: string,
  to: string,
  rootKey: FileIdentity,
  kept?: ReadonlySet<string>,
): Promise<void> {
  await mkdir(to, { mode: 0o700 });
  await chmod(to, 0o700);

  const entries = await readdir(from, { withFileTypes: true }).catch((error: unknown) => {
    // Staging records missing files against the copied inventory, even if the entire mount went.
    if (kept !== undefined && isMissing(error)) {
      return [];
    }

    throw error;
  });

  for (const entry of entries) {
    if (
      !entry.isFile() ||
      entry.name.endsWith('.partial') ||
      (kept !== undefined && !kept.has(entry.name))
    ) {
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

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function writeFileCopy(from: string, to: string): Promise<'copied' | 'gone'> {
  try {
    await copyFile(from, to);

    return 'copied';
  } catch (error) {
    if (isMissing(error)) {
      return 'gone';
    }

    throw error;
  }
}
