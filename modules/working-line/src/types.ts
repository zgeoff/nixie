import type { ThreadToolUses, ToolUseQuery } from '@heynixie/agent';
import type { Clock, SubjectRef, WiredRead } from '@heynixie/kernel';

// A new line for the pages that show the thread, or null to take the last one away.
export interface SentLine {
  readonly threadID: string;
  readonly value: string | null;
}

export interface WorkingLineOptions {
  readonly clock: Clock;

  // The newest calls of a thread's open turn, with known secrets already out.
  readonly readToolUses: (wired: WiredRead, query: ToolUseQuery) => Promise<ThreadToolUses>;

  // What the model may read of a call that still runs, from the tool's name and its input as JSON
  // text, or null for its name alone. nixie knows a new secret only once the call has kept it.
  readonly pickRunningInput: (toolName: string, input: string) => string | null;

  // Every card that waits for the user.
  readonly readWaitingQuestions: (
    wired: WiredRead,
  ) => Promise<readonly { readonly cause: readonly SubjectRef[] }[]>;

  // Empty when there is none.
  readonly readPersona: (wired: WiredRead) => Promise<string>;
  readonly watchers: {
    // How many pages show the thread.
    readonly read: (threadID: string) => number;

    // Runs onChange each time a count may have changed.
    readonly subscribe: (onChange: () => void) => () => void;
  };
  readonly writeLine: (line: SentLine) => void;
}

// Where the open turn began, in time and in the log.
export interface TurnStart {
  readonly atMs: number;
  readonly seq: number;
}

// A turn that is open now. Only memory holds it, so a restart begins with none.
export interface OpenTurn {
  readonly threadID: string;
  readonly turnID: string;

  // null until a round has read it.
  start: TurnStart | null;

  // How many times a tool use began or ended, and that count at the last request.
  changes: number;
  askedChanges: number;

  // Something was forgotten in this turn, so it shows no more lines.
  isQuiet: boolean;
  line: string | null;

  // A page came since the line was sent.
  isDueAgain: boolean;

  // The request that is out, or null.
  asking: AbortController | null;
}
