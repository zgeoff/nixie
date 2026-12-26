import { createContentKey, sealBytes } from '@heynixie/events';
import type { Reference } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import { BYTES_SUBJECT_TYPE, FILE_KINDS, FILE_SUBJECT_TYPE } from '../constants.ts';
import { pickMediaType } from '../life/pick-media-type.ts';

// A file copied once from an earlier system, saved by a feature and open to the threads named.
export interface FileImport {
  readonly fileID: string;

  // the ID the model already saw for the file, kept so earlier messages still name it
  readonly shortID: string;
  readonly name: string;
  readonly mediaType: string;
  readonly content: Uint8Array;

  // how long a recording plays, or null or left out for a file with no known length
  readonly durationMs?: number | null;

  // the feature that saved the file, which may hand it on
  readonly feature: string;
  readonly threadIDs: readonly string[];

  // Left out of files.list, for a working part of something else.
  readonly isListed?: false;

  // Open to every thread, whenever it was made.
  readonly isShared?: true;
  readonly atMs: number;
  readonly actorID: string;

  // What the file copies, so forgetting it forgets the file, and the events it came from.
  readonly references: readonly Reference[];
}

export interface ImportedFile {
  readonly records: readonly ImportRecord[];

  // The bytes as the files service keeps them, sealed under the key the records hold.
  readonly sealed: Uint8Array;
}

// The events that note the file and save it, as a running files service writes them, with the bytes
// sealed under a key of the file's own.
export function buildFileImport(file: FileImport, newID: () => string): ImportedFile {
  const key = createContentKey();

  const staged: ImportRecord = {
    eventID: newID(),
    atMs: file.atMs,
    actorID: file.actorID,
    kind: FILE_KINDS.staged,
    subject: { type: BYTES_SUBJECT_TYPE, id: file.fileID },
    clear: { atMs: file.atMs },
    content: { kind: 'present', payload: {} },
  };

  const mediaType = pickMediaType(file.mediaType);

  const saved: ImportRecord = {
    eventID: newID(),
    atMs: file.atMs,
    actorID: file.actorID,
    kind: FILE_KINDS.saved,
    subject: { type: FILE_SUBJECT_TYPE, id: file.fileID },
    shortID: file.shortID,
    references: file.references,
    clear: {
      feature: file.feature,
      mediaType,
      ruleType: mediaType,
      bytes: file.content.byteLength,
      threadIDs: [...new Set(file.threadIDs)],
      ...(file.isListed === false ? { isListed: false } : {}),
      ...(file.isShared === true ? { isShared: true } : {}),
    },
    content: {
      kind: 'present',
      payload: { name: file.name, key: key.toBase64(), durationMs: file.durationMs ?? null },
    },
  };

  return {
    records: [staged, saved],
    sealed: sealBytes(key, file.content, ['file', file.fileID]),
  };
}

// A file an earlier system handed to a thread after it was saved.
export interface OpenedImport {
  readonly fileID: string;
  readonly threadID: string;
  readonly atMs: number;
  readonly actorID: string;

  // The file it opens, so the opening goes when the file does, and the events it came from.
  readonly references: readonly Reference[];
}

export function buildOpenedImport(opened: OpenedImport, newID: () => string): ImportRecord {
  return {
    eventID: newID(),
    atMs: opened.atMs,
    actorID: opened.actorID,
    kind: FILE_KINDS.opened,
    subject: { type: BYTES_SUBJECT_TYPE, id: opened.fileID },
    references: opened.references,
    clear: { threadID: opened.threadID },
    content: { kind: 'present', payload: {} },
  };
}
