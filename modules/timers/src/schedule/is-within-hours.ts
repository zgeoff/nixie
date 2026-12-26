import { toMinuteOfDay } from './to-minute-of-day.ts';
import type { Hours } from './types.ts';

// Whether a minute of the day lies in the hours, both ends included. Hours with an end before their
// start run past midnight.
export function isWithinHours(hours: Hours | null, minute: number): boolean {
  if (hours === null) {
    return true;
  }

  const from = toMinuteOfDay(hours.from);
  const until = toMinuteOfDay(hours.until);

  return from <= until ? minute >= from && minute <= until : minute >= from || minute <= until;
}
