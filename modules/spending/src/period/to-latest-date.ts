import { MOST_DAYS_AHEAD } from '../constants.ts';
import { addDays } from './add-days.ts';
import { toZonedDate } from './to-zoned-date.ts';

// The zone whose date is the latest anywhere.
const LATEST_ZONE = 'Pacific/Kiritimati';

// The last date that a charge made by this time can carry, in any zone, with as many days on top as a
// clock may be wrong by.
export function toLatestDate(nowMs: number): string {
  return addDays(toZonedDate(nowMs, LATEST_ZONE), MOST_DAYS_AHEAD);
}
