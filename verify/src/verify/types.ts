export interface WaitClock {
  readonly nowMs: () => number;
  readonly sleep: (durationMs: number) => Promise<void>;
}

export type SignInPage = 'form' | 'signed-in';

export type EnrolKind = 'browser' | 'device';
