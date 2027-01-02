import type { SubjectRef, WiredRead, WiredReadPort, WiredTx } from '@heynixie/kernel';
import type { SearchQueries } from '@heynixie/search';
import type { PastedSpan, Text } from '../messages/types.ts';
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
  readonly sentBy?: Readonly<Record<string, string | undefined>>;
  readonly threadID?: string;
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

export interface RecordFailure {
  readonly kind: 'failed-turn';
  readonly threadID: string;
  readonly turnID: string;
  readonly atMs: number;
  readonly failure: string;
  readonly isCut: boolean;
}

export interface RecordPage {
  readonly entries: readonly (RecordEntry | RecordFailure)[];

  // Pass it back as after for the next page, or null on the last.
  readonly next: string | null;
}

type RecordSubjectType = `${string}.${string}`;

export interface RecordPlaceQuery {
  readonly threadID?: string;

  // Only what this inbox of the thread holds: what was delivered to it, and its own replies.
  readonly inboxID?: string;
  readonly participantID?: string;
  readonly messageID?: string;
  readonly include?: readonly Speaker[];
  readonly fromMs?: number;
  readonly toMs?: number;
  readonly includesFailures: boolean;
}

export interface OrdinaryRecordThread {
  readonly threadID: string;
  readonly inboxes: readonly {
    readonly inboxID: string;
    readonly participantID: string;
  }[];
}

export type OrdinaryRecordPlace =
  | {
      readonly kind: 'message';
      readonly threadID: string;
      readonly messageID: string;
      readonly seq: number;
      readonly atMs: number;
      readonly who: Speaker;
      readonly sentBy?: NonNullable<RecordEntry['sentBy']>;
      readonly sourceMessageID?: string;
    }
  | {
      readonly kind: 'failed-turn';
      readonly threadID: string;
      readonly turnID: string;
      readonly participantID: string;
      readonly seq: number;
      readonly atMs: number;
      readonly failure: string;
    };

export interface OrdinaryRecordLookup {
  readonly threadType: RecordSubjectType;
  readonly messageType: RecordSubjectType;
  readonly participant: {
    readonly field: string;
    readonly subjectType: RecordSubjectType;
    readonly filterDescription: string;
  };
  readonly search: SearchQueries;
  readonly readThread: WiredReadPort<[inboxID: string], string | null>;
  readonly readPlaces: WiredReadPort<
    [query: RecordPlaceQuery],
    {
      readonly threads: readonly OrdinaryRecordThread[];
      readonly places: readonly OrdinaryRecordPlace[];
    } | null
  >;
  readonly readTexts: WiredReadPort<
    [messageIDs: readonly string[]],
    ReadonlyMap<string, Text | null>
  >;
}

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

  // An exact delivery lookup uses the same sender and key as the original write.
  readonly delivery?: { readonly sender: string; readonly key: string };

  // Only the messages between two places in the log, both included.
  readonly fromSeq?: number;
  readonly toSeq?: number;

  readonly types?: readonly string[];

  // Only the forgotten messages.
  readonly isForgotten?: true;

  // Only the user's own messages, and what a runner heard them say.
  readonly isFromUser?: true;
  readonly omitsReferenceTypes?: true;
  readonly includesReference?: true;
  readonly limit: number;
}

// damaged: the store can't open what it says.
export interface RecordedMessage extends Message {
  readonly threadID: string;

  // Its place in the log.
  readonly seq: number;

  // The feature that delivered it, or the thread's runner for what the thread said.
  readonly sender: string;

  // The source of a delivery that refers to words stored on another subject.
  readonly reference?: SubjectRef;
  readonly state: 'present' | 'forgotten' | 'damaged';
}

export type ForgottenMessage =
  | {
      readonly kind: 'forgotten';
    }
  | { readonly kind: 'already-forgotten' }
  | { readonly kind: 'not-found' };
