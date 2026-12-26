import type { Manifest } from '@heynixie/backup-set';
import type { NumberedSet } from '../types.ts';

export interface StageFacts {
  readonly nowMs: number;
  readonly everyMs: number;

  // The position of the last forget in the log, or 0.
  readonly lastForgetSeq: number;

  // The newest set that wasn't withdrawn.
  readonly newest: Pick<NumberedSet, 'state' | 'logSeq' | 'stagedAtMs'> | null;
  readonly isAsked: boolean;
}

// Why a set is due now, or null. While one waits, no other is, so a job that is down can't fill the
// disk. A failed set counts towards the interval, so a broken job costs one set an interval.
export function pickStage(facts: StageFacts): Manifest['why'] | null {
  const newest = facts.newest;

  if (newest?.state === 'staged') {
    return null;
  }

  if (facts.lastForgetSeq > (newest?.logSeq ?? 0)) {
    return 'forget';
  }

  if (facts.isAsked) {
    return 'asked';
  }

  const sinceMs = newest === null ? facts.everyMs : facts.nowMs - newest.stagedAtMs;

  // A clock that went back must not put the next set off for as long as it went back.
  return sinceMs >= facts.everyMs || sinceMs < 0 ? 'schedule' : null;
}
