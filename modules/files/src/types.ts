import type { ActionOrigin, ReadTx, Scope, SubjectRef, WiredRead, WiredTx } from '@heynixie/kernel';
import type { z } from 'zod';

// Where the bytes are. It gets only sealed bytes, under an ID that says nothing. write replaces, and
// removing what isn't there is fine, because each runs again after a crash. Nothing asks it for a list.
export interface FileStorage {
  // true when the bytes live in nixie's store, so each copy of the store holds its own copy of them.
  readonly isInStore: boolean;
  readonly write: (id: string, sealed: Uint8Array) => Promise<void>;
  readonly read: (id: string) => Promise<Uint8Array | null>;
  readonly remove: (id: string) => Promise<void>;
}

export interface FileInfo {
  readonly id: string;
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: number;

  // A recording's length, read from its bytes, or null for any file whose bytes no reader of audio
  // reads.
  readonly durationMs: number | null;
}

export interface NewFile {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

// Stored, and not yet a file anyone can open. Save it in a transaction, or it is removed.
export interface StagedFile {
  readonly staged: string;
}

// Whoever asks: the context of a prepare or an attempt, or an apply's or a check's transaction.
export interface FileAsker {
  readonly action: ActionOrigin;
}

// What forgetting the file follows.
export interface SaveOptions {
  readonly copies: readonly SubjectRef[];
}

export type FileRead =
  | { readonly kind: 'read'; readonly file: FileInfo; readonly bytes: Uint8Array<ArrayBuffer> }

  // unknown, forgotten, or not the asker's to open: the three read alike, so an ID tells nothing
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged'; readonly detail: string };

interface FileReader<S extends Scope> extends FileAsker {
  readonly read: <T>(work: (tx: ReadTx<S>) => Promise<T>) => Promise<T>;
}

// What a feature does with files.
export interface Files {
  // Outside a transaction, as in prepare or a send's attempt. The thread that asked may open the
  // file once it is saved. A worker, which nobody asked, leaves asker out.
  readonly stage: (file: NewFile, asker?: FileAsker) => Promise<StagedFile>;

  // Makes it a file, with everything else the transaction writes.
  readonly save: (wired: WiredTx, staged: StagedFile, options: SaveOptions) => Promise<FileInfo>;

  // A file's facts, such as its size, without its bytes, or null when the asker may not open it.
  // Outside a transaction, with the context of a prepare or an attempt.
  readonly readInfo: <S extends Scope>(
    context: FileReader<S>,
    fileID: string,
  ) => Promise<FileInfo | null>;

  // Outside a transaction, with the context of a prepare or an attempt.
  readonly readBytes: <S extends Scope>(
    context: FileReader<S>,
    fileID: string,
  ) => Promise<FileRead>;
}

// Hands files on with a message, in the transaction that delivers it.
export interface GiveRequest {
  readonly fileIDs: readonly string[];
  readonly threadID: string;

  // An upload the message claims goes when the message does.
  readonly message: SubjectRef;
  readonly from: FileGiver;
}

export type FileGiver =
  | { readonly kind: 'action'; readonly action: ActionOrigin }
  | { readonly kind: 'thread'; readonly threadID: string }
  | { readonly kind: 'feature'; readonly name: string };

// The first file that kept the message from going: the giver may not open it, or it is one more than
// a message takes.
export interface GiveRefusal {
  readonly kind: 'no-file' | 'too-many-files';
  readonly fileID: string;
}

// Returns why nothing was given, or null. A refusal rolls back what the give wrote, so the caller
// delivers nothing of the message.
export type GiveFiles = (wired: WiredTx, request: GiveRequest) => Promise<GiveRefusal | null>;

// Hands on the files that a message's schema marks with field.file(), as a give does.
export interface GiveMarkedRequest extends Omit<GiveRequest, 'fileIDs'> {
  // The schema the message was parsed by, and the value it gave.
  readonly schema: z.ZodType;
  readonly value: unknown;
}

// Gives nothing and returns null for a value that names no file.
export type GiveMarkedFiles = (
  wired: WiredTx,
  request: GiveMarkedRequest,
) => Promise<GiveRefusal | null>;

// What a client may upload: each media type by name, and how big.
export interface UploadRule {
  readonly types: readonly string[];

  // as the bytes arrive, before a picture is shrunk
  readonly maxBytes: number;

  // How many of these types one message takes from whoever sends it. No limit when left out.
  readonly maxPerMessage?: number;

  // The longest recording, counted in whole seconds rounded up. No limit when left out.
  readonly maxDurationMs?: number;
}

// Why the bytes of an upload were not stored. no-upload: no upload waits for these bytes, because it
// was never made, its bytes came already, or its time ran out.
export type UploadRefusal =
  | { readonly kind: 'no-upload' }

  // not as long as the upload said, or not of the type it said
  | { readonly kind: 'not-what-it-said' }

  // a picture that doesn't decode, or a recording that no reader of audio reads
  | { readonly kind: 'unreadable' }

  // a picture still past the limit once it is shrunk
  | { readonly kind: 'too-big'; readonly maxBytes: number }
  | { readonly kind: 'too-long'; readonly maxDurationMs: number };

type UploadWrite = { readonly kind: 'stored' } | UploadRefusal;

// What the web route does beside the two operations.
export interface FilesWeb {
  // Takes the bytes of an upload the operation made room for. A picture is stored shrunk, and a
  // recording with the type and the length read from its bytes.
  readonly writeUpload: (fileID: string, bytes: Uint8Array) => Promise<UploadWrite>;

  // The bytes of a file whose open operation answered done.
  readonly readOpened: (fileID: string) => Promise<FileRead>;
}

// What a thread reads of the files its messages and results name. With wired, the read runs in that
// transaction; without, in one of its own.
export interface ThreadFiles {
  readonly readInfo: (
    threadID: string,
    fileID: string,
    wired?: WiredRead,
  ) => Promise<FileInfo | null>;
  readonly readBytes: (threadID: string, fileID: string) => Promise<FileRead>;
}

export interface FilesTables {
  files_files: {
    file_id: string;
    state: 'staged' | 'saved' | 'dropped';
    staged_at_ms: number;

    // the event that holds the name and the key; null until saved
    event_id: string | null;
    feature: string | null;
    media_type: string | null;

    // the type a message counts the file under, which for an upload is the type its rule took
    rule_type: string | null;
    bytes: number | null;
  };
  files_opens: { file_id: string; thread_id: string };
}

// Written by the storage that keeps bytes in nixie's own store, and by no projection.
export interface FileContentsTables {
  files_contents: { file_id: string; sealed: Uint8Array };
}

export interface FilesScope {
  readonly name: 'files';
  readonly tables: FilesTables;
  readonly subjects: 'files.file' | 'files.bytes';
}
