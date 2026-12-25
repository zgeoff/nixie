import { toZonedDate } from './to-zoned-date.ts';

const HOUR_MS = 60 * 60_000;

// The date that starts at the next local midnight of an IANA zone. It isn't always the next one of
// the calendar, because a zone that moves over the date line skips a date.
export function getNextDate(atMs: number, zone: string): string {
  const today = toZonedDate(atMs, zone);
  let laterMs = atMs + HOUR_MS;

  while (toZonedDate(laterMs, zone) === today) {
    laterMs += HOUR_MS;
  }

  return toZonedDate(laterMs, zone);
}
