import type { LastCheck, NumberedSet } from '../types.ts';

export interface NoticeFacts {
  readonly nowMs: number;
  readonly everyMs: number;

  // When this nixie started. While it was off, no set could be received.
  readonly startedAtMs: number;
  readonly lastPublished: Pick<NumberedSet, 'receivedAtMs'> | null;

  // The oldest set that failed since the last one was published.
  readonly firstFailed: Pick<NumberedSet, 'setID' | 'receivedAtMs'> | null;

  // The oldest set since then that got no receipt, a withdrawn one too, because each forget replaces
  // the set that waits and would otherwise start the wait again.
  readonly firstUnanswered: Pick<NumberedSet, 'setID' | 'stagedAtMs'> | null;

  // The oldest check that failed since the last good one.
  readonly firstFailedCheck: LastCheck | null;
}

export interface Notice {
  readonly cause: 'failed' | 'late' | 'check';
  readonly sinceMs: number;

  // The oldest set in trouble, so the user hears of one outage once. Null when none was staged.
  readonly setID: string | null;
}

export interface PickedNotice {
  readonly notice: Notice | null;

  // When the answer changes with no event, or null when it doesn't.
  readonly nextAtMs: number | null;
}

// The one thing wrong with the backups, or nothing: a set that failed, a set that nobody received for
// an interval, or a pair in storage that doesn't open.
export function pickNotice(facts: NoticeFacts): PickedNotice {
  const failed = facts.firstFailed;

  if (failed !== null) {
    return {
      notice: {
        cause: 'failed',
        sinceMs: failed.receivedAtMs ?? facts.nowMs,
        setID: failed.setID,
      },
      nextAtMs: null,
    };
  }

  // With nothing staged, the next set is due an interval after the last receipt.
  const waitsSinceMs =
    facts.firstUnanswered?.stagedAtMs ??
    Math.max(facts.lastPublished?.receivedAtMs ?? 0, facts.startedAtMs) + facts.everyMs;

  const lateAtMs = Math.max(waitsSinceMs, facts.startedAtMs) + facts.everyMs;

  if (facts.nowMs >= lateAtMs) {
    return {
      notice: {
        cause: 'late',
        sinceMs: lateAtMs,
        setID: facts.firstUnanswered?.setID ?? null,
      },
      nextAtMs: null,
    };
  }

  const check = facts.firstFailedCheck;

  return {
    notice: check === null ? null : { cause: 'check', sinceMs: check.atMs, setID: check.setID },
    nextAtMs: lateAtMs,
  };
}
