import { lstatSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { chmod, copyFile, mkdtemp, open, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { countMissingFiles } from '../files-folder/count-missing-files.ts';
import type { MissingFiles } from '../files-folder/count-missing-files.ts';
import { createFolderFlushed } from '../files-folder/create-folder-flushed.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { RESTORE_FILES_MARK, RESTORE_STAGE_PREFIX } from './constants.ts';
import { formatStageIdentity } from './format-stage-identity.ts';
import type { BackupFiles } from './types.ts';

interface WriteMissingFilesOptions {
  readonly flushFolder?: typeof writeFolderFlushed;
  readonly copyAttachment?: typeof copyFile;
}

// Adds each whole file of a backup's files that the files' folder lacks, and never replaces or
// removes one there. Check that every kept file is available before writing any.
export async function writeMissingFiles(
  copy: NonNullable<BackupFiles['filesCopy']>,
  kept: readonly string[],
  storeStage: string,
  options: WriteMissingFilesOptions = {},
): Promise<MissingFiles> {
  const flushFolder = options.flushFolder ?? writeFolderFlushed;
  const copyAttachment = options.copyAttachment ?? copyFile;

  const entries = await readdir(copy.from, { withFileTypes: true });

  const available = entries
    .filter((entry) => entry.isFile() && !entry.name.endsWith('.partial'))
    .map((entry) => entry.name);

  const counted = await countMissingFiles(
    () => Promise.resolve(kept),
    () => Promise.resolve(available),
  );

  if (counted.missing !== 0) {
    return counted;
  }

  const missing = available.filter(
    (name) => lstatSync(join(copy.to, name), { throwIfNoEntry: false }) === undefined,
  );

  await createFolderFlushed(copy.to, flushFolder);

  if (missing.length > 0) {
    await writeStagedFiles(copy, missing, storeStage, copyAttachment);
  }

  await flushFolder(copy.to);

  return counted;
}

async function writeStagedFiles(
  copy: NonNullable<BackupFiles['filesCopy']>,
  names: readonly string[],
  storeStage: string,
  copyAttachment: typeof copyFile,
): Promise<void> {
  const destination = realpathSync(copy.to);

  const staging = await mkdtemp(join(destination, RESTORE_STAGE_PREFIX));

  try {
    const identity = formatStageIdentity(lstatSync(staging, { bigint: true }), staging);

    writeFileSync(
      join(storeStage, RESTORE_FILES_MARK),
      JSON.stringify({ folder: staging, identity, names }),
      { flag: 'wx', flush: true },
    );

    for (const name of names) {
      await writeStagedFile(join(copy.from, name), join(staging, name), copyAttachment);
    }

    for (const name of names) {
      const target = join(destination, name);

      if (lstatSync(target, { throwIfNoEntry: false }) === undefined) {
        renameSync(join(staging, name), target);
      }
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function writeStagedFile(
  source: string,
  staged: string,
  copyAttachment: typeof copyFile,
): Promise<void> {
  await copyAttachment(source, staged);

  // What carried the backup here can have opened its files to other users.
  await chmod(staged, 0o600);

  const handle = await open(staged, 'r+');

  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
