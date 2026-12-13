import { formatGap } from './format-gap';
import { splitDateParts } from './split-date-parts';

// The enclosing message dates the end of the hold. Include both dates when it spans midnight.
export function formatHold(sinceMs: number, untilMs: number, timeZone: string): string {
  const start = splitDateParts(new Date(sinceMs), timeZone);
  const end = splitDateParts(new Date(untilMs), timeZone);
  const sameYear = start.year === end.year;
  const sameDay = sameYear && start.month === end.month && start.day === end.day;

  const show = (parts: typeof start) => {
    const time = `${parts.hour}:${parts.minute}`;
    const year = sameYear ? '' : ` ${parts.year}`;

    return sameDay ? time : `${parts.day} ${parts.month}${year} ${time}`;
  };

  return `You were held from ${show(start)} to ${show(end)} (${formatGap(untilMs - sinceMs)}).`;
}
