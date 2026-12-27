import type {
  ActionOrigin,
  ReadTx,
  Scope,
  SubjectRef,
  WiredRead,
  WiredReadPort,
  WiredTx,
} from '@heynixie/kernel';
import type { PictureFit } from './pictures/types.ts';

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

// A file whose record nixie can't open, so its name and its bytes are lost.
export interface DamagedFile {
  readonly kind: 'damaged';
}

export interface NewFile {
  // Kept without its folders and control characters, and at most 255 characters.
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
  readonly action: Pick<ActionOrigin, 'actor' | 'cause'>;
}

export interface SaveOptions {
  // The first item names what the file was made with.
  readonly copies: readonly SubjectRef[];

  // Every thread may open it, such as a picture of a library. A worker still reads it with readOwn.
  readonly isShared?: true;

  // Left out of files.list, for a working part of something else.
  readonly isListed?: false;
}

export type FileRead =
  | { readonly kind: 'read'; readonly file: FileInfo; readonly bytes: Uint8Array<ArrayBuffer> }

  // unknown, forgotten, or not the asker's to open: the three read alike, so an ID tells nothing
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged'; readonly detail: string };

export interface FileReader<S extends Scope> extends FileAsker {
  readonly read: <T>(work: (tx: ReadTx<S>) => Promise<T>) => Promise<T>;
}

// The transaction of a check, an impact or an apply, which holds who asks.
export interface FileAskerTx extends FileAsker {
  readonly wired: WiredRead;
}

// What a feature does with files.
export interface Files {
  // A feature can erase the private bytes it saved for one of its items.
  readonly forgetOwn: (wired: WiredTx, fileID: string) => Promise<void>;

  // Outside a transaction, as in prepare or a send's attempt. The thread that asked may open the
  // file once it is saved. A worker, which nobody asked, leaves asker out.
  readonly stage: (file: NewFile, asker?: FileAsker) => Promise<StagedFile>;

  // Makes it a file, with everything else the transaction writes.
  readonly save: (wired: WiredTx, staged: StagedFile, options: SaveOptions) => Promise<FileInfo>;

  // A file's facts, such as its size, without its bytes, or null when the asker may not open it. Pass
  // the context of a prepare or an attempt, or the transaction of a check, an impact or an apply.
  readonly readInfo: <S extends Scope>(
    from: FileReader<S> | FileAskerTx,
    fileID: string,
  ) => Promise<FileInfo | DamagedFile | null>;

  // Outside a transaction, with the context of a prepare or an attempt.
  readonly readBytes: <S extends Scope>(
    context: FileReader<S>,
    fileID: string,
  ) => Promise<FileRead>;

  // A file that this feature saved, whoever asks, so a worker can read it. Any other reads as missing.
  // Outside a transaction.
  readonly readOwn: <S extends Scope>(
    context: Pick<FileReader<S>, 'read'>,
    fileID: string,
  ) => Promise<FileRead>;

  // What the file was made with, which for an upload is the message that brought it. Null for an unknown or
  // forgotten file and for a file made with nothing.
  readonly readMadeWith: WiredReadPort<[fileID: string], SubjectRef | null>;
}

// Hands files on with a message, in the transaction that delivers it.
export interface GivenFiles {
  readonly fileIDs: readonly string[];

  // Texts in fields that take a file or a text. One that names no file is left out.
  readonly maybeFileIDs: readonly string[];
  readonly threadID: string;

  // An upload the message claims goes when the message does.
  readonly message: SubjectRef;
  readonly from: FileGiver;

  // Gives each file that the giver may still open and leaves out the rest, for a message that must
  // arrive.
  readonly isPartial?: true;
}

export type FileGiver =
  | { readonly kind: 'action'; readonly action: Pick<ActionOrigin, 'actor' | 'cause'> }
  | { readonly kind: 'thread'; readonly threadID: string }
  | { readonly kind: 'feature'; readonly name: string };

// The first file that kept the message from going: the giver may not open it, or it is one more than
// a message takes.
export interface GiveRefusal {
  readonly kind: 'no-file' | 'too-many-files';
  readonly fileID: string;
}

// Hands on the files that a message's schema marks with field.file().
export interface GiveRequest extends Omit<GivenFiles, 'fileIDs' | 'maybeFileIDs'> {
  // The JSON Schema of the value, whose field.file() marks show where each file is named.
  readonly schema: Readonly<Record<string, unknown>>;
  readonly value: unknown;
}

// Returns why nothing was given, or null, as for a value that names no file. A refusal rolls back what
// was written, so the caller delivers nothing of the message.
export type GiveFiles = (wired: WiredTx, request: GiveRequest) => Promise<GiveRefusal | null>;

// What a client may upload: each media type by name, and how big.
export interface UploadRule {
  readonly types: readonly string[];

  // Whether nixie takes these types now, read each time room is made for an upload. Always, when left
  // out.
  readonly isOn?: WiredReadPort<[], boolean>;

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

// The bytes of an upload, with the name its client gives the file. The name comes here and never in an
// action, so no record of an action keeps it.
export interface UploadedFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}

// What the web route does beside the two operations.
export interface FilesWeb {
  // The two operations, by name.
  readonly operations: { readonly upload: string; readonly open: string };

  // Takes the bytes of an upload the operation made room for. A picture is stored shrunk, and a
  // recording with the type and the length read from its bytes.
  readonly writeUpload: (fileID: string, upload: UploadedFile) => Promise<UploadWrite>;

  // The bytes of a file whose open operation answered done.
  readonly readOpened: (fileID: string) => Promise<FileRead>;

  // A WebP of at most 512 pixels on its longer side, for a file whose open operation answered done.
  // no-thumbnail: it is no picture, or one that doesn't decode.
  readonly readThumbnail: (fileID: string) => Promise<FileRead | { readonly kind: 'no-thumbnail' }>;
}

// A picture made to fit a model's limits, or why there is none.
export type PictureRead =
  | {
      readonly kind: 'picture';
      readonly mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
      readonly bytes: Uint8Array;
      readonly width: number;
      readonly height: number;
    }

  // unknown, forgotten, or not the thread's to open
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged'; readonly detail: string }

  // it doesn't decode
  | { readonly kind: 'unreadable'; readonly reason: string }
  | { readonly kind: 'too-big'; readonly maxBytes: number };

// One file as files.list shows it.
export interface ListedFile {
  readonly file: string;

  // null when the file's record is damaged
  readonly name: string | null;
  readonly mediaType: string;
  readonly bytes: number;
  readonly durationMs: number | null;
  readonly savedAtMs: number;

  // the feature that saved it, which is files for an upload
  readonly feature: string;

  // the thread that made it, or else the first that it was opened to
  readonly threadID: string | null;

  // what the file was made with, which for an upload is the message that brought it
  readonly madeWith: SubjectRef | null;
}

// What a thread reads of the files its messages and results name. With wired, the read runs in that
// transaction; without, in one of its own.
export interface ThreadFiles {
  // The type of a file's subject, by which its short ID is found.
  readonly subjectType: string;
  readonly readInfo: (
    threadID: string,
    fileID: string,
    wired?: WiredRead,
  ) => Promise<FileInfo | DamagedFile | null>;
  readonly readBytes: (threadID: string, fileID: string) => Promise<FileRead>;

  // The picture, or the part that fit names, as a copy that nixie never stores.
  readonly readPicture: (threadID: string, fileID: string, fit: PictureFit) => Promise<PictureRead>;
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

    // where the save stands in the log, which orders the list, and when it was; null until saved
    saved_seq: number | null;
    saved_at_ms: number | null;

    // what the file was made with
    made_with_type: string | null;
    made_with_id: string | null;

    // 1 when every thread may open it
    is_shared: number;

    // 0 when the list leaves it out
    is_listed: number;

    // the thread it was made in, or else the first it was opened to
    thread_id: string | null;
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
