import { lstatSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { chmod, copyFile, mkdtemp, open, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { countMissingFiles } from '../files-folder/count-missing-files.ts';
import type { KeptFile, MissingFiles } from '../files-folder/count-missing-files.ts';
import { countMissingInFolder } from '../files-folder/count-missing-in-folder.ts';
import { createFolderFlushed } from '../files-folder/create-folder-flushed.ts';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';
import { RESTORE_FILES_MARK, RESTORE_STAGE_PREFIX } from './constants.ts';
import { formatStageIdentity } from './format-stage-identity.ts';
import type { BackupFiles } from './types.ts';

interface WriteMissingFilesOptions {
  readonly flushFolder?: typeof writeFolderFlushed;
  readonly copyAttachment?: typeof copyFile;
}

// Adds the snapshot's files that are missing at the destination. Check that every kept file is
// available before writing any.
export async function writeMissingFiles(
  copy: NonNullable<BackupFiles['filesCopy']>,
  kept: readonly KeptFile[],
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

  const missing = kept.filter(
    (file) => lstatSync(join(copy.to, file.name), { throwIfNoEntry: false }) === undefined,
  );

  await createFolderFlushed(copy.to, flushFolder);

  if (missing.length > 0) {
    const incomplete = await writeStagedFiles(copy, missing, storeStage, copyAttachment);

    if (incomplete > 0) {
      return { missing: incomplete, kept: counted.kept };
    }
  }

  await flushFolder(copy.to);

  return counted;
}

async function writeStagedFiles(
  copy: NonNullable<BackupFiles['filesCopy']>,
  files: readonly KeptFile[],
  storeStage: string,
  copyAttachment: typeof copyFile,
): Promise<number> {
  const destination = realpathSync(copy.to);

  const staging = await mkdtemp(join(destination, RESTORE_STAGE_PREFIX));

  try {
    const identity = formatStageIdentity(lstatSync(staging, { bigint: true }), staging);

    writeFileSync(
      join(storeStage, RESTORE_FILES_MARK),
      JSON.stringify({ folder: staging, identity, names: files.map((file) => file.name) }),
      { flag: 'wx', flush: true },
    );

    for (const file of files) {
      await writeStagedFile(join(copy.from, file.name), join(staging, file.name), copyAttachment);
    }

    const counted = await countMissingInFolder({
      filesDir: staging,
      listKept: () => Promise.resolve(files),
    });

    if (counted.missing > 0) {
      return counted.missing;
    }

    for (const file of files) {
      const target = join(destination, file.name);

      if (lstatSync(target, { throwIfNoEntry: false }) === undefined) {
        renameSync(join(staging, file.name), target);
      }
    }

    return 0;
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
