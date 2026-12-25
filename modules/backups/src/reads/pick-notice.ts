import type { NumberedSet } from '../types.ts';

export interface NoticeFacts {
  readonly nowMs: number;
  readonly everyMs: number;

  // The newest set that the job answered for.
  readonly answered: Pick<NumberedSet, 'state' | 'receivedAtMs'> | null;

  // The oldest set since then, a withdrawn one too, because each forget replaces the set that waits
  // and would otherwise start the wait again.
  readonly firstUnanswered: Pick<NumberedSet, 'stagedAtMs'> | null;
}

export interface BackupsNotice {
  readonly cause: 'failed' | 'late';
  readonly sinceMs: number;
}

// What the line above every page says: a set that nobody took for an interval, else a newest set
// that failed. A late set is always newer than the one that failed.
export function pickNotice(facts: NoticeFacts): BackupsNotice | null {
  if (facts.firstUnanswered !== null) {
    const lateAtMs = facts.firstUnanswered.stagedAtMs + facts.everyMs;

    if (facts.nowMs >= lateAtMs) {
      return { cause: 'late', sinceMs: lateAtMs };
    }
  }

  return facts.answered?.state === 'failed' && facts.answered.receivedAtMs !== null
    ? { cause: 'failed', sinceMs: facts.answered.receivedAtMs }
    : null;
}
