import type { ReadTx } from '@heynixie/kernel';
import { FILES_SERVICE } from '../constants.ts';
import type { DamagedFile, FileInfo, FilesScope } from '../types.ts';
import { findSavedPayload } from './find-saved-payload.ts';

export interface SavedFile {
  readonly kind: 'saved';
  readonly info: FileInfo;
  readonly key: Uint8Array;

  // Uploaded by a client, so a picture is one that nixie encoded itself.
  readonly isUpload: boolean;
}

export interface DamagedRecord extends DamagedFile {
  readonly detail: string;
}

// The file's facts and key, or null when it is unknown, was never saved, or was forgotten.
export async function readSavedFile(
  tx: ReadTx<FilesScope>,
  fileID: string,
): Promise<SavedFile | DamagedRecord | null> {
  const row = await tx.db
    .selectFrom('files_files')
    .select(['event_id', 'feature', 'media_type', 'bytes'])
    .where('file_id', '=', fileID)
    .where('state', '=', 'saved')
    .executeTakeFirst();

  if (row?.event_id === undefined || row.event_id === null) {
    return null;
  }

  const opened = await tx.readPayload(row.event_id);

  const found = findSavedPayload(opened);

  if (found === null) {
    return null;
  }

  if (found.kind === 'damaged') {
    return {
      kind: 'damaged',
      detail: `the record of the file ${fileID} is damaged: ${found.detail}`,
    };
  }

  return {
    kind: 'saved',
    info: {
      id: fileID,
      name: found.payload.name,
      mediaType: row.media_type ?? '',
      bytes: row.bytes ?? 0,
      durationMs: found.payload.durationMs,
    },
    key: Uint8Array.fromBase64(found.payload.key),
    isUpload: row.feature === FILES_SERVICE,
  };
}
