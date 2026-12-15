import type { Log } from '@heynixie/log/records';

export interface CompactionSettings {
  readonly threshold: number;

  readonly headsUp: number;

  readonly summaryTokens: number;

  // the most tokens one text block of a tool result keeps when it enters a transcript
  readonly toolResultTokens: number;
}

export interface ContextSize {
  readonly size: number;
  readonly window: number;
}

export interface LogContext {
  readonly log: Log;
}
