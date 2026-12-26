import type { LocalDate } from './types.ts';

const DAY_MS = 86_400_000;

// The instant at which the zone's clock first shows the local time. A time that the clock skips
// gives the first instant after the gap, and a time that it shows twice gives the first of the two.
export function buildLocalInstant(
  date: LocalDate,
  minuteOfDay: number,
  offsetAt: (instantMs: number) => number,
): number {
  const localMs = Date.UTC(date.year, date.month - 1, date.day, 0, minuteOfDay);
  const offsets = [...new Set([offsetAt(localMs - DAY_MS), offsetAt(localMs + DAY_MS)])];

  const valid = offsets.flatMap((offset) =>
    offsetAt(localMs - offset) === offset ? [localMs - offset] : [],
  );

  return valid.length > 0 ? Math.min(...valid) : getGapEnd(offsets, localMs, offsetAt);
}

const STEP_MS = 1000;

// Searches for the instant at which the offset changes, between the 2 readings of the local time.
function getGapEnd(
  offsets: readonly number[],
  localMs: number,
  offsetAt: (instantMs: number) => number,
): number {
  const afterOffset = Math.max(...offsets);
  let low = localMs - afterOffset;
  let high = localMs - Math.min(...offsets);

  while (high - low > STEP_MS) {
    const middle = low + Math.floor((high - low) / 2 / STEP_MS) * STEP_MS;

    if (offsetAt(middle) === afterOffset) {
      high = middle;
    } else {
      low = middle;
    }
  }

  return high;
}
