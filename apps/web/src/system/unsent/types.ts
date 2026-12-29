import type { SubjectRef } from '../modules/types.ts';

interface UnsentFile {
  readonly name: string;
  readonly mediaType: string;

  // its ID once nixie holds the bytes
  readonly uploadedAs: string | null;
}

// A part of the text that you pasted or dropped, in the units that the browser counts a selection in.
export interface PastedSpan {
  readonly start: number;
  readonly end: number;
  readonly source: 'pasted' | 'dropped';
}

// Why a message waits for you, besides its age and the session that wrote it. maybe-sent: nixie may
// have posted it, so it never goes out again.
export interface UnsentRefusal {
  readonly kind: 'refused' | 'asked' | 'maybe-sent' | 'files-missing';
  readonly reason: string;
}

// A message as the browser keeps it until nixie answers that it is posted.
export interface UnsentMessage {
  readonly clientActionID: string;

  // the operation that posts it, such as conversation.post
  readonly operation: string;

  // whose page you wrote it on, such as a task. null for the conversation
  readonly about: SubjectRef | null;
  readonly fields?: MessageFields;

  // The ID protects only the session that made it.
  readonly sessionID: string;
  readonly text: string;
  readonly pasted: readonly PastedSpan[];
  readonly zone: string;
  readonly writtenAtMs: number;

  // Its first ID, which stays when it takes a new one: the key of its files in the browser's
  // database, and what a discard names.
  readonly filesID: string;
  readonly files: readonly UnsentFile[];

  // its place among the messages written in this browser
  readonly order: number;

  // You pressed Send on it, so it goes out however old it is.
  readonly isChosen: boolean;
  readonly failures: number;
  readonly retryAtMs: number | null;
  readonly refusal: UnsentRefusal | null;

  // nixie no longer had a file once already, and it went out again with a new upload
  readonly hasUploadedAgain: boolean;
}

export type UnsentState =
  | 'sending'
  | 'waiting'
  | 'held'
  | 'refused'
  | 'asked'
  | 'maybe-sent'
  | 'files-missing'

  // posted by this page, which shows it until the page reads the message itself
  | 'sent';

// What a message became once nixie posted it.
export interface UnsentPost {
  // what nixie answered
  readonly value: unknown;

  // Its first answer was lost, so its turn may have ended before this one came.
  readonly isEarlier: boolean;
}

// A message as a page shows it.
export interface UnsentEntry extends Partial<UnsentPost> {
  readonly message: UnsentMessage;
  readonly state: UnsentState;

  // whether another session wrote it, so nixie may hold it already
  readonly isFromOtherSession: boolean;

  // whether a reload keeps it
  readonly isStored: boolean;
}

// What you wrote, for the operation that posts it.
export interface UnsentDraft {
  readonly operation: string;
  readonly about: SubjectRef | null;
  readonly fields?: MessageFields;
  readonly text: string;
  readonly pasted?: readonly PastedSpan[];
  readonly files?: readonly File[];
}

// The storage one tab shares with the browser's other tabs of this nixie.
export interface TabStorage {
  readonly read: (key: string) => string | null;

  // every key that starts with the prefix
  readonly listKeys: (prefix: string) => readonly string[];

  // false when the browser refuses it or has no room
  readonly write: (key: string, text: string) => boolean;
  readonly remove: (key: string) => void;

  // told after another tab changed something
  readonly subscribe: (onChange: () => void) => () => void;

  // runs work while no other tab runs work under the name
  readonly runExclusive: (name: string, work: () => Promise<void>) => Promise<void>;
  readonly files: TabFiles;
}

interface TabFiles {
  readonly write: (id: string, files: readonly File[]) => Promise<void>;

  // the files under the ID, or none when the browser has cleared them
  readonly read: (id: string) => Promise<readonly File[]>;
  readonly remove: (id: string) => Promise<void>;
  readonly clear: () => Promise<void>;
}

export interface UnsentSender {
  readonly readFiles: (message: UnsentMessage) => Promise<readonly File[]>;

  // Every message that waits, then each one this page posted. The same array until one changes.
  readonly list: () => readonly UnsentEntry[];
  readonly subscribe: (onChange: () => void) => () => void;
  readonly add: (draft: UnsentDraft) => void;

  // Sends a message that waits for you, or one that waits to try again, now.
  readonly send: (clientActionID: string, fields?: MessageFields) => void;
  readonly discard: (clientActionID: string) => void;

  // Tries every message that waits to try again, now.
  readonly wake: () => void;

  // Pass the forgotten message ID, null for an erased action, or no argument on reconnect.
  readonly lookAgain: (messageID?: string | null) => void;

  // Asks nixie again about each message that waits for your approval, after an action ended.
  readonly lookAtAsked: () => void;

  // Sends what waits until the returned function runs.
  readonly start: () => () => void;
}

export type MessageFields = Readonly<Record<string, string | number>>;
