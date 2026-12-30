import { lstatSync, renameSync } from 'node:fs';
import { chmod, copyFile, open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { KeptFile, MissingFiles } from '../files-folder/count-missing-files.ts';
import { createFolderFlushed } from '../files-folder/create-folder-flushed.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import type { BackupFiles } from './types.ts';

interface WriteMissingFilesOptions {
  readonly flushFolder?: typeof writeFolderFlushed;
  readonly copyAttachment?: typeof copyFile;
}

// Adds the snapshot's files that are missing at the destination, each whole under its name. A cut
// can leave some of them there, which a rerun accepts, and a .partial, which a rerun writes over.
export async function writeMissingFiles(
  copy: NonNullable<BackupFiles['filesCopy']>,
  kept: readonly KeptFile[],
  options: WriteMissingFilesOptions = {},
): Promise<MissingFiles> {
  const flushFolder = options.flushFolder ?? writeFolderFlushed;
  const copyAttachment = options.copyAttachment ?? copyFile;

  await createFolderFlushed(copy.to, flushFolder);

  for (const file of kept) {
    const target = join(copy.to, file.name);

    if (lstatSync(target, { throwIfNoEntry: false }) !== undefined) {
      continue;
    }

    const partial = `${target}.partial`;

    try {
      await copyAttachment(join(copy.from, file.name), partial);

      const bytes = await writePartialFlushed(partial);

      if (bytes !== file.sealedBytes) {
        return { missing: 1, kept: kept.length };
      }

      renameSync(partial, target);
    } finally {
      await rm(partial, { force: true });
    }
  }

  await flushFolder(copy.to);

  return { missing: 0, kept: kept.length };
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
