import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import { isDayOver } from '../providers/is-day-over.ts';

interface KeyDay {
  readonly lastDay?: string | undefined;
}

interface Now {
  readonly nowMs: number;
}

// Refuses a key whose last day is over, which nixie would connect and then show as ended.
export function checkLastDay(given: KeyDay, tx: Now): InvalidInput | undefined {
  return isDayOver(given.lastDay, tx.nowMs)
    ? invalid('lastDay', 'The last day of this key is over. Give a later day, or leave it out.')
    : undefined;
}
