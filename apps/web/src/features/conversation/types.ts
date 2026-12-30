import type { OutputOf, WirePreview } from '@heynixie/contract';
import type { PastedSpan } from '../../system/unsent/types.ts';

// Any string fits but the ID of an agent's inbox, because it names another kind.
export type ThreadID = string & { readonly subjectType?: 'conversation.thread' };

export type Message = OutputOf<'conversation.read'>[number] & {
  readonly agentLabel?: string;
  readonly agentName?: string;
  readonly originThreadID?: string;
  readonly scheduleID?: string;
  readonly sourceMessageID?: string;
  readonly replyTo?: string;
  readonly pasted?: readonly PastedSpan[];
};

export type ToolUseEnded = Extract<WirePreview, { kind: 'tool-use-ended' }>;

export interface TurnCall {
  readonly name: string;
  readonly outcome: ToolUseEnded['outcome'] | null;
}

export interface ReplyPreview {
  readonly messageID: string;
  readonly text: string;
}

// The words of a reply whose stream broke off.
export interface CutReply extends ReplyPreview {
  readonly turnID: string;
}

export interface TurnPreview {
  readonly messageID?: string;
  readonly turnID: string;
  readonly text: string;
  readonly calls: readonly TurnCall[];
}

// What the running turn needs before it can reach its model.
export type ModelWait = Pick<Extract<WirePreview, { kind: 'model-wait' }>, 'waitsFor'>;

// Why the running turn waits: to try its model again at a time, or for what its model needs.
export type RetryWait =
  | Pick<Extract<WirePreview, { kind: 'retry-wait' }>, 'reason' | 'nextAtMs'>
  | ModelWait;

// What the stream told of an inbox's open turn.
export interface LiveTurn {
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
