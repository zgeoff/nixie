import { splitDateParts } from './split-date-parts.ts';

// The idle clock's words, as v1 wrote them: the owner's local time on a 24-hour clock.
export function formatClockText(nowMs: number, zone: string): string {
  const parts = splitDateParts(nowMs, zone);

  return `It's ${parts.hour}:${parts.minute}.`;
}
