import type { ConversionOutcome } from './types';

// What the report says of a task that the import can't hold to all that v1 held it to.
export function formatHeldDetail(outcome: ConversionOutcome, lostHolds: readonly string[]): string {
  const lost = `v2 can't hold it yet to ${lostHolds.join(' or ')}`;

  return outcome.taskID === null
    ? `${outcome.detail}; ${lost}`
    : `${outcome.detail} and paused, because ${lost}. Check on its page what it may do, then resume it there`;
}
