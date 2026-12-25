import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';

// Why the two times of an event don't go together, or null.
export function findTimeFault(start: string, end: string): InvalidInput | null {
  if (start.includes('T') !== end.includes('T')) {
    return invalid(
      'end',
      'give start and end in the same form: both with a time, or both as a date',
    );
  }

  return Date.parse(end) > Date.parse(start)
    ? null
    : invalid(
        'end',
        'end the event after it starts; an all-day event ends the day after its last day',
      );
}
