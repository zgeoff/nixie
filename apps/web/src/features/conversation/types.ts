import type { OutputOf, WirePreview } from '@heynixie/contract';

export type Message = OutputOf<'conversation.read'>[number];

export type ToolUseEnded = Extract<WirePreview, { kind: 'tool-use-ended' }>;

type TurnEnded = Extract<WirePreview, { kind: 'turn-ended' }>;

export interface TurnCall {
  readonly name: string;
  readonly outcome: ToolUseEnded['outcome'] | null;
}

// What the model does in the turn that runs now. The stream sends it as a preview that a reconnect
// never replays, and the reply itself always arrives as a message.
export interface TurnPreview {
  readonly turnID: string;
  readonly text: string;
  readonly calls: readonly TurnCall[];
}

// unseen: the page saw the use start but never got its end, since a preview sent while the
// stream was away, such as across a restart, is never replayed.
export interface EndedCall {
  readonly name: string;
  readonly outcome: ToolUseEnded['outcome'] | 'unseen';
}

// A turn that ended while this page watched, placed after the newest message at its end.
export interface EndedTurn {
  readonly turnID: string;
  readonly outcome: TurnEnded['outcome'];
  readonly calls: readonly EndedCall[];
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

// What the last turns came to nothing over: whether the last one failed, with none begun since, and
// how many summaries in a row failed.
export interface TurnTrouble {
  readonly hasFailedTurn: boolean;
  readonly failedSummaries: number;
}

export interface OutboxEntry {
  readonly clientMessageID: string;
  readonly text: string;

  // the zone and the clock of the device as the message was sent, which a retry keeps
  readonly zone: string;
  readonly writtenAtMs: number;
  readonly status: 'sending' | 'sent' | 'failed' | 'refused' | 'unknown';
  readonly failures: number;

  // set once nixie took the message
  readonly messageID?: string;
  readonly retryAt?: number;
  readonly reason?: string;
  readonly isHeld?: boolean;
}
