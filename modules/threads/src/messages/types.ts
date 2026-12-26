import type { ActionOrigin, SubjectRef, WiredTx } from '@heynixie/kernel';

// A part of the user's text that they pasted or dropped in, and so aren't their own words. Offsets
// count UTF-16 code units, as a JavaScript string's length does.
export interface PastedSpan {
  readonly start: number;
  readonly end: number;
  readonly source: 'pasted' | 'dropped';
}

export interface Text {
  readonly text: string;
  readonly pasted?: readonly PastedSpan[];

  // The stored files that came with the words, which the thread that gets the message may open.
  readonly fileIDs?: readonly string[];

  // The name of the device the user wrote from, as it was then.
  readonly session?: string;

  // The zone their device was in, such as Asia/Tokyo, which the time they sent it shows in.
  readonly zone?: string;
}

// What a thread said, and the sender's own copies of it: forgetting one erases both.
export interface Said {
  readonly text: string;
  readonly copies?: readonly SubjectRef[];

  // Whoever heard it may not have heard it all, such as a reply that the user spoke over.
  readonly isCutShort?: true;
}

// Words that a runner heard the user say, such as on a call, and its own copies of them.
export interface Heard {
  readonly text: string;
  readonly copies?: readonly SubjectRef[];
}

// The first file that kept the message from going: the sender may not open it, or it is one more
// than a message takes. Nothing of the message was kept.
export interface FileRefusal {
  readonly kind: 'no-file' | 'too-many-files';
  readonly fileID: string;
}

// Opens the files a message names to the thread that gets it, in the sender's transaction, or
// returns why it opened none. It returns null for a value that names no file.
export type GiveFiles = (wired: WiredTx, request: GivenFiles) => Promise<FileRefusal | null>;

export interface GivenFiles {
  // The JSON Schema of the value, whose field.file() marks show where each file is named.
  readonly schema: Readonly<Record<string, unknown>>;
  readonly value: unknown;
  readonly threadID: string;
  readonly message: SubjectRef;

  // Whoever sends the message, who must be able to open each file.
  readonly from:
    | { readonly kind: 'action'; readonly action: Pick<ActionOrigin, 'actor' | 'cause'> }
    | { readonly kind: 'thread'; readonly threadID: string }
    | { readonly kind: 'feature'; readonly name: string };

  // Gives each file that the sender may still open and leaves out the rest, for a message that must
  // arrive.
  readonly isPartial?: true;
}
