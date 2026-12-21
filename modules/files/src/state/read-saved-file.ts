import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import type { FileInfo, FilesScope } from '../types.ts';

const content = z.object({
  name: z.string(),
  key: z.base64(),
  durationMs: z.int().nullable(),
});

export interface SavedFile {
  readonly info: FileInfo;
  readonly key: Uint8Array;
}

// The file's name and key, or null when it is unknown, was never saved, or was forgotten.
export async function readSavedFile(
  tx: ReadTx<FilesScope>,
  fileID: string,
): Promise<SavedFile | null> {
  const row = await tx.db
    .selectFrom('files_files')
    .selectAll()
    .where('file_id', '=', fileID)
    .where('state', '=', 'saved')
    .executeTakeFirst();

  if (row?.event_id === undefined || row.event_id === null) {
    return null;
  }

  const opened = await tx.readPayload(row.event_id);

  if (opened.kind === 'damaged') {
    throw new Error(`the record of the file ${fileID} is damaged: ${opened.detail}`);
  }

  if (opened.kind === 'erased') {
    return null;
  }

  const held = content.parse(opened.payload);

  return {
    info: {
      id: fileID,
      name: held.name,
      mediaType: row.media_type ?? '',
      bytes: row.bytes ?? 0,
      durationMs: held.durationMs,
    },
    key: Uint8Array.fromBase64(held.key),
  };
}
