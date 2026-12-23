import type { PartReport } from '@heynixie/kernel';
import type { CheckOutcome } from '../types.ts';

export interface HealthFacts {
  readonly nowMs: number;
  readonly everyMs: number;
  readonly startedAtMs: number;
  readonly lastReceivedAtMs: number | null;
  readonly lastCheck: CheckOutcome | null;
}

// Backups are late after two intervals with no set received, counted from the start when the last one
// is older, because nothing could be received while nixie was off.
export function pickHealth(facts: HealthFacts): PartReport {
  if (facts.nowMs - Math.max(facts.lastReceivedAtMs ?? 0, facts.startedAtMs) > 2 * facts.everyMs) {
    return { isReady: false, reason: 'no backup was received for two intervals' };
  }

  if (facts.lastCheck === 'broken') {
    return { isReady: false, reason: "the newest backup doesn't open" };
  }

  return facts.lastCheck === 'no-answer'
    ? { isReady: false, reason: 'the backup job did not fetch the newest backup for its check' }
    : { isReady: true };
}
