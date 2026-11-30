import { copyFile, mkdir, open, rename, rm, writeFile } from 'node:fs/promises';
import { claimFileLock } from '@heynixie/async';
import { createDatabaseCopy, startDatabase } from '@heynixie/db/database';
import { localBackupFileReads } from '@heynixie/wire/backup';
import type { DataStorage } from '../utils/data-storage';

export const localDataStorage: DataStorage = {
  startDatabase,
  writeDatabaseCopy: createDatabaseCopy,
  claimFileLock,
  files: {
    ...localBackupFileReads,
    createDirectories: async (path) => {
      await mkdir(path, { recursive: true, mode: 0o700 });
    },
    createDirectory,
    copyFile,
    renameFile: rename,
    removeFile: (path) => rm(path, { force: true, recursive: true }),
    writeFile,
    writeFileToDisk: writeToDisk,
    writeDirectoryToDisk: writeToDisk,
  },
};

// mkdir without recursive fails when the directory exists, so one call checks and claims it.
async function createDirectory(path: string): Promise<boolean> {
  try {
    await mkdir(path, { mode: 0o700 });

    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      return false;
    }

    throw error;
  }
}

async function writeToDisk(path: string): Promise<void> {
  const handle = await open(path, 'r');

  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
