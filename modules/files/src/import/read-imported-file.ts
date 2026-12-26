import { unsealBytes } from '@heynixie/events';
import type { EventLog } from '@heynixie/events';
import type { ReadTransaction } from '@heynixie/storage';
import { BYTES_SUBJECT_TYPE, FILE_KINDS, FILE_SUBJECT_TYPE } from '../constants.ts';
import { parseOpenedClear } from '../state/parse-opened-clear.ts';
import { parseSavedClear } from '../state/parse-saved-clear.ts';
import { parseSavedPayload } from '../state/parse-saved-payload.ts';
import type { FileStorage } from '../types.ts';

// The store that an import writes, and the storage of its files.
export interface ImportedFiles {
  readonly read: <T>(work: (tx: ReadTransaction, log: EventLog) => Promise<T>) => Promise<T>;
  readonly files: Pick<FileStorage, 'read'>;
}

// An imported file as nixie holds it, for an import to check against its source.
export interface ImportedFileRead {
  readonly name: string;
  readonly mediaType: string;

  // every thread that opens the file, each once, sorted
  readonly threadIDs: readonly string[];

  // null when the storage holds no bytes for the file, or they don't open
  readonly bytes: Uint8Array | null;
}

// Reads an imported file from its events and then its bytes, or null when no event saved it. Call it
// outside a transaction, because a transaction can't wait for the storage.
export async function readImportedFile(
  store: ImportedFiles,
  fileID: string,
): Promise<ImportedFileRead | null> {
  const saved = await store.read((tx, log) => readSavedFile(tx, log, fileID));

  if (saved === null) {
    return null;
  }

  const sealed = await store.files.read(fileID);

  return {
    name: saved.name,
    mediaType: saved.mediaType,
    threadIDs: saved.threadIDs,
    bytes: sealed === null ? null : openSealed(saved.key, sealed, fileID),
  };
}

// An imported file has one event per thread that showed it, far below this.
const EVENTS_PER_FILE = 1000;

async function readSavedFile(tx: ReadTransaction, log: EventLog, fileID: string) {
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

  const clear = parseSavedClear(saved.clear);
  const payload = parseSavedPayload(opened.payload);

  const byteEvents = await log.read(tx, {
    subject: { type: BYTES_SUBJECT_TYPE, id: fileID },
    limit: EVENTS_PER_FILE,
  });

  const opens = byteEvents
    .filter((event) => event.kind === FILE_KINDS.opened)
    .map((event) => parseOpenedClear(event.clear).threadID);

  return {
    name: payload.name,
    mediaType: clear.mediaType,
    threadIDs: [...new Set([...clear.threadIDs, ...opens])].toSorted(),
    key: payload.key,
  };
}

function openSealed(key: string, sealed: Uint8Array, fileID: string): Uint8Array | null {
  try {
    return unsealBytes(Uint8Array.fromBase64(key), sealed, ['file', fileID]);
  } catch {
    return null;
  }
}
