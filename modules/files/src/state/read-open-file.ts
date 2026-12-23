import type { ReadTx } from '@heynixie/kernel';
import type { FileGiver, FilesScope } from '../types.ts';
import { probeCanOpen } from './probe-can-open.ts';
import type { OpenRules } from './probe-can-open.ts';
import { readSavedFile } from './read-saved-file.ts';
import type { DamagedRecord, SavedFile } from './read-saved-file.ts';

// The saved file for whoever asks, or null when it is unknown, forgotten, or not theirs to open.
export async function readOpenFile(
  tx: ReadTx<FilesScope>,
  openRules: OpenRules,
  fileID: string,
  asker: FileGiver,
): Promise<SavedFile | DamagedRecord | null> {
  const canOpen = await probeCanOpen(tx, openRules, fileID, asker);

  return canOpen ? readSavedFile(tx, fileID) : null;
}
