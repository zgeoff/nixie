import { toZonedDate } from './to-zoned-date.ts';

const MINUTE_MS = 60_000;

// No day is longer, even when the clocks go back in it.
const LONGEST_DAY_MINUTES = 26 * 60;

// The instant that the day at an instant ends in an IANA zone. Every zone is a whole number of minutes
// from UTC, so a day ends on one.
export function pickDayEnd(atMs: number, zone: string): number {
  const today = toZonedDate(atMs, zone);
  const minute = Math.floor(atMs / MINUTE_MS);
  let last = minute;
  let next = minute + LONGEST_DAY_MINUTES;

  while (next - last > 1) {
    const middle = Math.floor((last + next) / 2);

    if (toZonedDate(middle * MINUTE_MS, zone) === today) {
      last = middle;
    } else {
      next = middle;
    }
  }

  return next * MINUTE_MS;
}
