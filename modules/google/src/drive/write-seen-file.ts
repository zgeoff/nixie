import type { WriteTx } from '@heynixie/kernel';
import { writeSeen } from '../items/write-seen.ts';
import type { GoogleScope } from '../types.ts';
import { FILE_SUBJECT_TYPE } from './constants.ts';
import { fileID } from './file-id.ts';
import type { DriveFile } from './types.ts';

// Keeps what a card needs of a file, and returns the file's ID.
export async function writeSeenFile(
  tx: WriteTx<GoogleScope>,
  accountID: string,
  file: DriveFile,
): Promise<ReturnType<typeof fileID.parse>> {
  const id = await writeSeen(tx, {
    type: FILE_SUBJECT_TYPE,
    accountID,
    googleID: file.googleID,
    version: file.version,
    facts: { ...file.facts },
  });

  return fileID.parse(id);
}
