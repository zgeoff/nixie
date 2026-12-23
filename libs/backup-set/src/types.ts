export interface HistoryLine {
  readonly lineID: string;

  // The first position of the log on this line.
  readonly fromSeq: number;
}

export interface CopyMark {
  readonly copyID: string;

  // The position of the log that the copy holds.
  readonly logSeq: number;

  // The lines of history the store was on, oldest first. Each restore starts a new one.
  readonly lines: readonly HistoryLine[];
}

export interface Manifest extends CopyMark {
  readonly format: 1;
  readonly set: number;
  readonly why: 'schedule' | 'forget' | 'asked';
  readonly stagedAtMs: number;
  readonly copies: readonly {
    readonly name: 'nixie.db' | 'keys.db';
    readonly bytes: number;
    readonly sha256: string;
  }[];
}

export type Receipt = { readonly format: 1; readonly set: number } & (
  | { readonly outcome: 'published'; readonly publish: number }
  | { readonly outcome: 'failed'; readonly failure: string }
);

export type PairIssue = 'keys-older' | 'other-line';
