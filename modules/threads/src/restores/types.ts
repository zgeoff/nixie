// A thread that a restore cut in the middle of something.
export interface RestoredThread {
  readonly threadID: string;
  readonly kind: string;
  readonly hasOpenRun: boolean;
  readonly hasOpenStep: boolean;

  // How many of the actions it caused had not ended.
  readonly openActions: number;
}

export interface Restored {
  // When the copy was made.
  readonly copiedAtMs: number;
  readonly threads: readonly RestoredThread[];
}
