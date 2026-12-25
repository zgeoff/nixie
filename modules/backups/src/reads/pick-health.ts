import type { PartReport } from '@heynixie/kernel';
import type { CheckOutcome } from '../types.ts';
import { formatLastBackup } from './format-last-backup.ts';

export interface HealthFacts {
  readonly nowMs: number;
  readonly everyMs: number;
  readonly startedAtMs: number;
  readonly lastReceivedAtMs: number | null;
  readonly lastCheck: CheckOutcome | null;

  // The user's time zone, or null before the worker's first look, when the last backup isn't known.
  readonly zone: string | null;
}

// A part that isn't ready has no note, so the line about the last backup follows its reason.
export function pickHealth(facts: HealthFacts): PartReport {
  const reason = pickReason(facts);
  const line = facts.zone === null ? null : formatLastBackup(facts.lastReceivedAtMs, facts.zone);

  if (reason !== null) {
    return { isReady: false, reason: line === null ? reason : `${reason}. ${line}` };
  }

  return line === null ? { isReady: true } : { isReady: true, note: line };
}

// Backups are late after two intervals with no set received, counted from the start when the last one
// is older, because nothing could be received while nixie was off.
function pickReason(facts: HealthFacts): string | null {
  if (facts.nowMs - Math.max(facts.lastReceivedAtMs ?? 0, facts.startedAtMs) > 2 * facts.everyMs) {
    return 'no backup was received for two intervals';
  }

  if (facts.lastCheck === 'broken') {
    return "the newest backup doesn't open";
  }

  return facts.lastCheck === 'no-answer'
    ? 'the backup job did not fetch the newest backup for its check'
    : null;
}
