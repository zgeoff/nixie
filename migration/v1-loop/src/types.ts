import type { JsonObject } from '@heynixie/events';

// One imported v1 history event on the conversation thread, with the content of a summary opened.
export interface HistoryEvent {
  readonly eventID: string;
  readonly v1Sequence: number;
  readonly atMs: number;
  readonly v1Kind: string;
  readonly content:
    | { readonly kind: 'present'; readonly payload: JsonObject | null }
    | { readonly kind: 'erased' };
}

// One message the conversation importer wrote, in v1 order. Its ID is the ID of the history event
// that holds the v1 record.
export interface ImportedMessage {
  readonly messageID: string;
  readonly atMs: number;
}

export interface LoopPlan {
  // v1's newest summary of the conversation, and the newest message it covers, or null when v1
  // kept none or forgot it.
  readonly summary: {
    readonly text: string;
    readonly atMs: number;
    readonly throughMessageID: string | null;

    // The history event that holds v1's summary record, which the imported summary copies.
    readonly eventID: string;
  } | null;

  // The newest message v1 had read; the loop reads after it.
  readonly last: ImportedMessage | null;
}
