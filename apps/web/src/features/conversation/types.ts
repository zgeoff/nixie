import type { OutputOf, WirePreview } from '@heynixie/contract';

export type ThreadID = string & { readonly subjectType?: 'conversation.thread' };

interface MessageHeader {
  readonly messageID: string;
  readonly atMs: number;
  readonly author:
    | { readonly kind: 'actor'; readonly actorID: string }
    | { readonly kind: 'sender'; readonly sender: string; readonly threadID?: string };
  readonly agentLabel?: string;
  readonly visibility?: 'transcript';
  readonly agentName?: string;
  readonly originThreadID?: string;
  readonly scheduleID?: string;
  readonly sourceMessageID?: string;
  readonly replyTo?: string;

  // what the message reports on, such as a call
  readonly about?: { readonly type: string; readonly id: string };
}

export type Message = MessageHeader &
  (
    | { readonly state: 'present'; readonly text: string; readonly files?: readonly string[] }
    | { readonly state: 'forgotten' }
    | { readonly state: 'fresh-start' }
  );

export interface ReplyPreview {
  readonly messageID: string;
  readonly text: string;
}

// The words of a reply whose stream broke off.
export interface CutReply extends ReplyPreview {
  readonly turnID: string;
}

export interface TurnPreview {
  // the reply being written, absent until the first words of one
  readonly messageID?: string;
  readonly turnID: string;
  readonly text: string;
}

// What the running turn needs before it can reach its model.
export type ModelWait = Pick<Extract<WirePreview, { kind: 'model-wait' }>, 'waitsFor'>;

// Why the running turn waits: to try its model again at a time, or for what its model needs.
export type RetryWait =
  | Pick<Extract<WirePreview, { kind: 'retry-wait' }>, 'reason' | 'nextAtMs'>
  | ModelWait;

// What the stream told of an inbox's open turn.
export interface LiveTurn {
  readonly workingLine?: string | null;

  // null when the stream told of its wait alone
  readonly turnID: string | null;

  // null while the turn doesn't wait for its model
  readonly retryWait: RetryWait | null;
}

// One record of the conversation's transcript, newest last.
export type TranscriptRecord = OutputOf<'agent.transcript'>[number];

// What the last turns came to nothing over: the event that ended the last one, when it failed and
// none began since, and how many summaries in a row failed.
export interface TurnTrouble {
  readonly failedTurnEventID: string | null;
  readonly failedSummaries: number;
}
