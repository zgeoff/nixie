import type { SubjectRef, WiredRead, WiredTx } from '@heynixie/kernel';
import type { PastedSpan } from '../messages/types.ts';
import type { Message } from '../types.ts';

// user: the user's own words, typed or heard. assistant: what the thread itself said. others: words from another
// thread, a feature or another actor.
export type Speaker = 'user' | 'assistant' | 'others';

// One message as threads.read shows it.
export interface RecordEntry {
  readonly messageID: string;
  readonly who: Speaker;

  // Who sent an entry that is neither the user's nor the reader's own: the thread that said or sent
  // it, or the feature that delivered it.
  readonly sentBy?: { readonly thread: string } | { readonly feature: string };
  readonly atMs: number;

  // Null once the message was forgotten.
  readonly text: string | null;

  // The parts of text that the user pasted or dropped in, counted from its start.
  readonly pasted?: readonly PastedSpan[];

  // The files that came with the words, which the reader may open when they were given to it.
  readonly fileIDs?: readonly string[];

  // The message runs on past text.
  readonly isCut: boolean;
}

export interface RecordPage {
  readonly entries: readonly RecordEntry[];

  // Pass it back as after for the next page, or null on the last.
  readonly next: string | null;
}

// Who asks to read what was said, as the kernel knows the read's action.
export interface RecordCaller {
  readonly actorID: string;
  readonly cause: readonly SubjectRef[];
}

export type CanReadRecord = (
  wired: WiredRead,
  caller: RecordCaller,
  threadID: string,
) => Promise<boolean>;

export type ReadRecord = (
  wired: WiredRead,
  threadID: string,
  query: RecordQuery,
) => Promise<readonly RecordedMessage[]>;

export type ForgetMessage = (
  wired: WiredTx,
  threadID: string,
  messageID: string,
) => Promise<ForgottenMessage>;

// One page of a thread's record, oldest first. Pass at most one of after, before, isNewest and
// messageID: after and before page from a message, isNewest reads the last page, and messageID
// reads one message.
export interface RecordQuery {
  readonly after?: string;
  readonly before?: string;
  readonly isNewest?: true;
  readonly messageID?: string;

  // Only the messages between two places in the log, both included.
  readonly fromSeq?: number;
  readonly toSeq?: number;

  // Only the forgotten messages.
  readonly isForgotten?: true;

  // Only the user's own messages, and what a runner heard them say.
  readonly isFromUser?: true;
  readonly limit: number;
}

// damaged: the store can't open what it says.
export interface RecordedMessage extends Message {
  readonly threadID: string;

  // Its place in the log.
  readonly seq: number;

  // The feature that delivered it, or the thread's runner for what the thread said.
  readonly sender: string;
  readonly state: 'present' | 'forgotten' | 'damaged';
}

export type ForgottenMessage =
  | {
      readonly kind: 'forgotten';
    }
  | { readonly kind: 'already-forgotten' }
  | { readonly kind: 'not-found' };
