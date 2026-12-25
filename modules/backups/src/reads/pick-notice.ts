import type { NumberedSet } from '../types.ts';

export interface NoticeFacts {
  readonly nowMs: number;
  readonly everyMs: number;

  // The newest set that the job answered for.
  readonly answered: Pick<NumberedSet, 'state' | 'receivedAtMs'> | null;

  // The oldest set since then that still waits. A withdrawn one can't be late, because the job must
  // not send it.
  readonly firstWaiting: Pick<NumberedSet, 'stagedAtMs'> | null;
}

export interface BackupsNotice {
  readonly cause: 'failed' | 'late';
  readonly sinceMs: number;
}

// What the line above every page says: a set that nobody took for an interval, else a newest set
// that failed. A late set is always newer than the one that failed.
export function pickNotice(facts: NoticeFacts): BackupsNotice | null {
  if (facts.firstWaiting !== null) {
    const lateAtMs = facts.firstWaiting.stagedAtMs + facts.everyMs;

    if (facts.nowMs >= lateAtMs) {
      return { cause: 'late', sinceMs: lateAtMs };
    }
  }

  return facts.answered?.state === 'failed' && facts.answered.receivedAtMs !== null
    ? { cause: 'failed', sinceMs: facts.answered.receivedAtMs }
    : null;
}
