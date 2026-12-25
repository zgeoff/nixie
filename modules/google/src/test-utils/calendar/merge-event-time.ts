import type { StoredTime } from './types.ts';

interface GivenTime {
  readonly date?: string | null | undefined;
  readonly dateTime?: string | null | undefined;
}

// A time after a body changed it: a part that the body leaves out stays, and a null takes a part away.
// null for a time that then has both a day and a moment, or neither, which Google refuses.
export function mergeEventTime(stored: GivenTime, given: GivenTime): StoredTime | null {
  const merged = { ...stored, ...given };
  const date = merged.date ?? null;
  const dateTime = merged.dateTime ?? null;

  if (date !== null) {
    return dateTime === null ? { date } : null;
  }

  return dateTime === null ? null : { dateTime };
}
