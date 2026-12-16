import type { ReadTx } from '@heynixie/core';
import { isRecord } from '@zgeoff/std';

export interface StoredFile {
  readonly file: string;
  readonly run: string;
  readonly eventID: string;
  readonly name: string;
  readonly bytes: number;
  readonly mediaType: string;
  readonly content: Uint8Array<ArrayBuffer>;
}

// A file the caller's scope holds, or one a send handed to it, with its name and bytes. Undefined
// for an unknown file, another scope's file, and a forgotten one.
export function readStoredFile(
  tx: ReadTx,
  scope: string,
  file: string,
  isSentFileVisible: boolean,
): StoredFile | undefined {
  const isSentShown = isSentFileVisible ? 1 : 0;

  const row = tx.get(
    `SELECT run_id, event_id, bytes, media_type FROM code_files AS f WHERE file_id = ? AND (scope = ?
      OR (? AND EXISTS (SELECT 1 FROM code_sends AS s WHERE s.file_id = f.file_id AND s.scope = ?)))`,
    file,
    scope,
    isSentShown,
    scope,
  );

  const eventID = row?.['event_id'];
  const run = row?.['run_id'];

  if (typeof eventID !== 'string' || typeof run !== 'string') {
    return undefined;
  }

  const payload = tx.readPayload(eventID);
  const content = tx.readAttachment(eventID, file);

  if (payload.kind !== 'present' || content.kind !== 'present') {
    return undefined;
  }

  const paths = payload.payload['paths'];

  const entry = Array.isArray(paths)
    ? paths.find((item) => isRecord(item) && item['file'] === file)
    : undefined;

  const path = isRecord(entry) && typeof entry['path'] === 'string' ? entry['path'] : file;

  return {
    file,
    run,
    eventID,
    name: path.slice(path.lastIndexOf('/') + 1),
    bytes: Number(row?.['bytes']),
    mediaType: String(row?.['media_type']),
    content: content.bytes,
  };
}
