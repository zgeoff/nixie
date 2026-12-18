import type {
  ActionOrigin,
  CheckTx,
  InvalidInput,
  ReadTx,
  Scope,
  SubjectRef,
  WiredRead,
  WiredTx,
} from '@heynixie/kernel';
import type { z } from 'zod';

// Where the bytes are. It gets only sealed bytes, under an ID that says nothing. write replaces, and
// removing what isn't there is fine, because each runs again after a crash. Nothing asks it for a list.
export interface FileStorage {
  readonly write: (id: string, sealed: Uint8Array) => Promise<void>;
  readonly read: (id: string) => Promise<Uint8Array | null>;
  readonly remove: (id: string) => Promise<void>;
}

export interface FileInfo {
  readonly id: string;
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: number;

  // an audio file's length, when whoever stored it measured it
  readonly durationMs: number | null;
}

export interface NewFile {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
  readonly durationMs?: number;
}

// Stored, and not yet a file anyone can open. Keep it in a transaction, or it is removed.
export interface StagedFile {
  readonly staged: string;
}

// Whoever asks: the context of a prepare or an attempt, or an apply's or a check's transaction.
export interface FileAsker {
  readonly action: ActionOrigin;
}

// What forgetting the file follows.
export interface KeepOptions {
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
  // file once it is kept. A worker, which nobody asked, leaves asker out and delivers the file.
  readonly stage: (file: NewFile, asker?: FileAsker) => Promise<StagedFile>;

  // Makes it a file, with everything else the transaction writes.
  readonly keep: (wired: WiredTx, staged: StagedFile, options: KeepOptions) => Promise<FileInfo>;

  // Keeps a file that the same session uploaded, or returns null when it has none by that ID.
  readonly keepUpload: (
    tx: FileAsker & { readonly wired: WiredTx },
    fileID: string,
    options: KeepOptions,
  ) => Promise<FileInfo | null>;

  // What a file is, for a card or a result, or null when the asker may not open it.
  readonly readInfo: (
    tx: FileAsker & { readonly wired: WiredRead },
    fileID: string,
  ) => Promise<FileInfo | null>;

  // Outside a transaction, with the context of a prepare or an attempt.
  readonly readBytes: <S extends Scope>(
    context: FileReader<S>,
    fileID: string,
  ) => Promise<FileRead>;

  // Holds each field.file() of an input to its types and size, for an operation's check.
  readonly readIssues: <S extends Scope>(
    tx: CheckTx<S>,
    schema: z.ZodType,
    input: unknown,
  ) => Promise<readonly InvalidInput[]>;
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

// Returns why nothing was given, or null.
export type GiveFiles = (wired: WiredTx, request: GiveRequest) => Promise<GiveRefusal | null>;

// What a client may upload: each media type by name, and how big.
export interface UploadRule {
  readonly types: readonly string[];
  readonly maxBytes: number;

  // How many of these types one message takes from whoever sends it. No limit when left out.
  readonly maxPerMessage?: number;
}

// What the web route does beside the two operations.
export interface FilesWeb {
  // Takes the bytes of an upload the operation made room for. They count only when they are as long
  // as it said, and a picture only when it is one.
  readonly writeUpload: (fileID: string, bytes: Uint8Array) => Promise<'stored' | 'refused'>;

  // The bytes of a file whose open operation answered done.
  readonly readOpened: (fileID: string) => Promise<FileRead>;
}

// What runs a thread reads of the files its messages and results name.
export interface ThreadFiles {
  readonly readInfo: (threadID: string, fileID: string) => Promise<FileInfo | null>;
  readonly readBytes: (threadID: string, fileID: string) => Promise<FileRead>;
}

export interface FilesTables {
  files_files: {
    file_id: string;
    state: 'staged' | 'kept' | 'dropped';
    staged_at_ms: number;

    // the event that holds the name and the key; null until kept
    event_id: string | null;
    feature: string | null;
    media_type: string | null;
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
