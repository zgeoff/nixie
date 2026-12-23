import { BACKUP_SET_SUBJECT_TYPE } from '../constants.ts';
import type { LastCheck, NumberedSet, WaitingRead } from '../types.ts';

export interface WaitingFacts {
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

// One thing that waits for the user, or nothing: a set that failed, a set that nobody received for
// an interval, or a pair in storage that doesn't open. It keeps the subject of the oldest set, so
// the user hears of one outage once.
export function pickWaiting(facts: WaitingFacts): WaitingRead {
  const failed = facts.firstFailed;

  if (failed !== null) {
    return buildItem(failed.setID, failed.receivedAtMs ?? facts.nowMs);
  }

  // With nothing staged, the next set is due an interval after the last receipt.
  const waitsSinceMs =
    facts.firstUnanswered?.stagedAtMs ??
    Math.max(facts.lastPublished?.receivedAtMs ?? 0, facts.startedAtMs) + facts.everyMs;

  const lateAtMs = Math.max(waitsSinceMs, facts.startedAtMs) + facts.everyMs;

  if (facts.nowMs >= lateAtMs) {
    return buildItem(facts.firstUnanswered?.setID ?? 'none-staged', lateAtMs);
  }

  const check = facts.firstFailedCheck;

  return check === null
    ? { items: [], nextAtMs: lateAtMs }
    : { ...buildItem(check.setID, check.atMs), nextAtMs: lateAtMs };
}

function buildItem(setID: string, sinceMs: number): WaitingRead {
  return {
    items: [{ subject: { type: BACKUP_SET_SUBJECT_TYPE, id: setID }, sinceMs, level: 'alert' }],
    nextAtMs: null,
  };
}
