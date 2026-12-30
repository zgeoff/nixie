import type { OutputOf, WirePreview } from '@heynixie/contract';
import type { PastedSpan } from '../../system/unsent/types.ts';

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

type TurnEnded = Extract<WirePreview, { kind: 'turn-ended' }>;

export interface TurnCall {
  readonly name: string;
  readonly outcome: ToolUseEnded['outcome'] | null;
}

export interface ReplyPreview {
  readonly untilRead?: true;
  readonly messageID: string;
  readonly text: string;
}

export interface TurnPreview {
  readonly messageID?: string;
  readonly turnID: string;
  readonly text: string;
  readonly calls: readonly TurnCall[];
}

// A turn that ended while this page watched, placed after the newest message at its end.
export interface EndedTurn {
  readonly messageID?: string;
  readonly turnID: string;
  readonly outcome: TurnEnded['outcome'];

  // the words the model had written of a reply that never came whole, or blank
  readonly text: string;
  readonly afterMessageID: string | null;
}

// What the running turn needs before it can reach its model.
export type ModelWait = Pick<Extract<WirePreview, { kind: 'model-wait' }>, 'waitsFor'>;

// Why the running turn waits: to try its model again at a time, or for what its model needs.
export type RetryWait =
  | Pick<Extract<WirePreview, { kind: 'retry-wait' }>, 'reason' | 'nextAtMs'>
  | ModelWait;

// One record of the conversation's transcript, newest last.
export type TranscriptRecord = OutputOf<'agent.transcript'>[number];

// What the last turns came to nothing over: the event that ended the last one, when it failed and
// none began since, and how many summaries in a row failed.
export interface TurnTrouble {
  readonly failedTurnEventID: string | null;
  readonly failedSummaries: number;
}
