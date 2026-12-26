import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { SET_FILES } from '@heynixie/backup-set';
import { writeFolderFlushed } from '../files-folder/write-folder-flushed.ts';

// Removes one set. Call it under the job's lock. The marker goes first, so a kill leaves no set that
// is marked whole and lacks a file.
export async function removeSetFolder(folder: string): Promise<void> {
  await rm(join(folder, SET_FILES.complete), { force: true });
  await writeFolderFlushed(folder);
  await rm(folder, { recursive: true, force: true });
}
