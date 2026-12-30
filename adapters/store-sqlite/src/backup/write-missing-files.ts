import { lstatSync, renameSync } from 'node:fs';
import { chmod, copyFile, open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createFolderFlushed } from '../files-folder/create-folder-flushed.ts';
import type { KeptFile } from '../files-folder/list-missing-files.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import type { BackupFiles } from './types.ts';

interface WriteMissingFilesOptions {
  readonly flushFolder?: typeof writeFolderFlushed;
  readonly copyAttachment?: typeof copyFile;
}

// Adds the backup's files that are missing at the destination, each whole under its name, and returns
// the first whose copy came out incomplete, or null. A cut can leave some of them there, which a
// rerun accepts, and a .partial, which a rerun writes over.
export async function writeMissingFiles(
  copy: NonNullable<BackupFiles['filesCopy']>,
  held: readonly KeptFile[],
  options: WriteMissingFilesOptions = {},
): Promise<KeptFile | null> {
  const flushFolder = options.flushFolder ?? writeFolderFlushed;
  const copyAttachment = options.copyAttachment ?? copyFile;

  await createFolderFlushed(copy.to, flushFolder);

  for (const file of held) {
    const target = join(copy.to, file.name);

    if (lstatSync(target, { throwIfNoEntry: false }) !== undefined) {
      continue;
    }

    const partial = `${target}.partial`;

    try {
      await copyAttachment(join(copy.from, file.name), partial);

      const bytes = await writePartialFlushed(partial);

      if (bytes !== file.sealedBytes) {
        return file;
      }

      renameSync(partial, target);
    } finally {
      await rm(partial, { force: true });
    }
  }

  await flushFolder(copy.to);

  return null;
}

// Returns the size of the file once its bytes are on the disk.
async function writePartialFlushed(partial: string): Promise<number> {
  // What carried the backup here can have opened its files to other users.
  await chmod(partial, 0o600);

  const handle = await open(partial, 'r+');

  try {
    await handle.sync();

    const info = await handle.stat();

    return info.size;
  } finally {
    await handle.close();
  }
}
