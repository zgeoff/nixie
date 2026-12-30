import type { ToolUseOutcome } from '../types.ts';

// Which calls of a thread to read, at most 200 of them.
// actionID gives the one call that began the action, turn the newest calls of the open turn, and
// fromSeq and toSeq the oldest calls between two places in the log, both included.
export type ToolUseQuery = { readonly threadID: string; readonly limit: number } & (
  | { readonly actionID: string }
  | { readonly turn: 'open' }
  | { readonly fromSeq: number; readonly toSeq: number }
);

export interface ThreadToolUses {
  // The turn that is open now, or null when none is.
  readonly turn: {
    readonly turnID: string;
    readonly startedAtMs: number;
    readonly startedSeq: number;
  } | null;

  // Oldest first.
  readonly calls: readonly ThreadToolUse[];
}

// One tool use, as another feature reads it.
export interface ThreadToolUse {
  // Its place in the log.
  readonly seq: number;
  readonly turnID: string;
  readonly atMs: number;

  // The tool's name, which a forget keeps.
  readonly name: string;

  // null for a call that began no action.
  readonly actionID: string | null;

  // null while it runs.
  readonly outcome: ToolUseOutcome | null;

  // The input as JSON text, and the words the model read. Each is whole, with every known secret cut
  // out, and null when it is forgotten, expired or damaged.
  readonly input: string | null;
  readonly result: string | null;
}

export interface TurnFailureQuery {
  readonly threadID: string;
  readonly fromSeq: number;
  readonly toSeq: number;
}

export interface TurnFailureEntry {
  readonly turnID: string;
  readonly seq: number;
  readonly atMs: number;
  readonly reason: string | null;
}

// A transcript, whose ID changes with every opening.
export interface TranscriptRef {
  readonly id: string;
  readonly openedSeq: number;
}

// One turn as the user's own client shows it, with no words.
export interface TurnView {
  readonly turnID: string;
  readonly startedAtMs: number;

  // null while the turn is open, as are outcome and replyID.
  readonly endedAtMs: number | null;
  readonly outcome: 'finished' | 'interrupted' | 'failed' | 'limit' | null;

  // The message that ended the turn, or null when it said nothing.
  readonly replyID: string | null;
  readonly lastRequestID?: string;
  readonly tools: readonly {
    readonly name: string;
    readonly outcome: ToolUseOutcome | null;
    readonly actionID: string | null;
  }[];

  // How full the model was at its last answer, or null when its provider reported no tokens.
  readonly context: { readonly tokens: number; readonly window: number } | null;

  // How many summaries had failed in a row by this turn.
  readonly failedSummaries: number;

  // The summary the turn opened with, or null when it opened with none.
  readonly compaction: {
    readonly cause: 'threshold';
    readonly tokensBefore: number | null;
    readonly tokensAfter: number | null;
  } | null;

  // The items the turn showed the model, as <namespace>:<id>@<version>.
  readonly shownItems: readonly string[];
}
