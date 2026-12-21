import { unsealBytes } from '@heynixie/events';
import type { EventLog } from '@heynixie/events';
import { buildOwner } from '@heynixie/storage';
import type { ReadTransaction } from '@heynixie/storage';
import { z } from 'zod';
import { BYTES_SUBJECT_TYPE, FILES_SERVICE, FILE_KINDS, FILE_SUBJECT_TYPE } from '../constants.ts';
import { FILES_MIGRATIONS } from '../schema/files-migrations.ts';
import type { FileContentsTables } from '../types.ts';

const owner = buildOwner<FileContentsTables>(FILES_SERVICE, FILES_MIGRATIONS);
const savedClear = z.object({ mediaType: z.string(), threadIDs: z.array(z.string()) });
const savedPayload = z.object({ name: z.string(), key: z.base64() });
const openedClear = z.object({ threadID: z.string() });

// An imported file has one event per thread v1 showed it in, far below this.
const EVENTS_PER_FILE = 1000;

// An imported file as the store holds it, for an import to check against its source.
export interface ImportedFileRead {
  readonly name: string;
  readonly mediaType: string;

  // every thread that opens the file, each once, sorted
  readonly threadIDs: readonly string[];

  // null when the store holds no bytes for the file, or they don't open
  readonly bytes: Uint8Array | null;
}

// Reads an imported file from its events and the bytes kept in nixie's own store, or null when no
// event saved it.
export async function readImportedFile(
  tx: ReadTransaction,
  log: EventLog,
  fileID: string,
): Promise<ImportedFileRead | null> {
  const fileEvents = await log.read(tx, {
    subject: { type: FILE_SUBJECT_TYPE, id: fileID },
    limit: EVENTS_PER_FILE,
  });

  const saved = fileEvents.find((event) => event.kind === FILE_KINDS.saved);

  if (saved === undefined) {
    return null;
  }

  const opened = await log.readPayload(tx, saved.eventID);

  if (opened.kind !== 'present') {
    return null;
  }

  const clear = savedClear.parse(saved.clear);
  const payload = savedPayload.parse(opened.payload);

  const byteEvents = await log.read(tx, {
    subject: { type: BYTES_SUBJECT_TYPE, id: fileID },
    limit: EVENTS_PER_FILE,
  });

  const opens = byteEvents
    .filter((event) => event.kind === FILE_KINDS.opened)
    .map((event) => openedClear.parse(event.clear).threadID);

  const row = await owner
    .toTables(tx)
    .selectFrom('files_contents')
    .select('sealed')
    .where('file_id', '=', fileID)
    .executeTakeFirst();

  return {
    name: payload.name,
    mediaType: clear.mediaType,
    threadIDs: [...new Set([...clear.threadIDs, ...opens])].toSorted(),
    bytes: row === undefined ? null : openSealed(payload.key, row.sealed, fileID),
  };
}

function openSealed(key: string, sealed: Uint8Array, fileID: string): Uint8Array | null {
  try {
    return unsealBytes(Uint8Array.fromBase64(key), sealed, ['file', fileID]);
  } catch {
    return null;
  }
}
