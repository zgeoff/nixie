import { toZonedDate } from './to-zoned-date.ts';

const QUARTER_MS = 15 * 60_000;

// No day is longer, even when the clocks go back in it.
const LONGEST_DAY_QUARTERS = 26 * 4;

// The instant that the day at an instant ends in an IANA zone. Every zone is a whole number of quarter
// hours from UTC, so a day ends on one.
export function pickDayEnd(atMs: number, zone: string): number {
  const today = toZonedDate(atMs, zone);
  const quarter = Math.floor(atMs / QUARTER_MS);
  let last = quarter;
  let next = quarter + LONGEST_DAY_QUARTERS;

  while (next - last > 1) {
    const middle = Math.floor((last + next) / 2);

    if (toZonedDate(middle * QUARTER_MS, zone) === today) {
      last = middle;
    } else {
      next = middle;
    }
  }

  return next * QUARTER_MS;
}
