import type { JsonObject } from '@heynixie/events';

// One imported v1 history event, with its sealed content opened when the plan needs it: the
// content of a message, a report or a void, and null for any other kind.
export interface HistoryEvent {
  readonly eventID: string;

  // The v1 record's sequence, which other v1 records use to name it.
  readonly v1Sequence: number;
  readonly atMs: number;
  readonly actorID: string;

  // The v1 kind, without the history prefix.
  readonly v1Kind: string;

  // The v1 thread, or null for a record v1 kept on no thread.
  readonly thread: string | null;
  readonly content:
    | { readonly kind: 'present'; readonly payload: JsonObject | null }
    | { readonly kind: 'erased'; readonly erasedAtMs: number | null };
}

export interface PlannedMessage {
  // The ID of the history event that holds the v1 record.
  readonly messageID: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly content:
    | { readonly kind: 'present'; readonly text: string }
    | { readonly kind: 'erased'; readonly erasedAtMs: number | null };
  readonly copiedFrom: readonly string[];
}

export interface ConversationPlan {
  readonly contextID: string | null;
  readonly sessionEventIDs: readonly string[];
  readonly messages: readonly PlannedMessage[];
}
