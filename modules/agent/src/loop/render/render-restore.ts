import { formatEventTime } from '../time/format-event-time.ts';

// v1's notice of a restore, whose own time stands on the line that holds it.
export function renderRestore(takenAtMs: number, timeZone: string): string {
  return `nixie was restored from a backup taken at ${formatEventTime(takenAtMs, timeZone)}. The log holds nothing after that time.`;
}
