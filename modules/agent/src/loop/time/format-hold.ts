import { formatGap } from './format-gap.ts';
import { pickMessageZone } from './pick-message-zone.ts';
import { splitDateParts } from './split-date-parts.ts';

// How long the thread was held, in v1's words: the times alone within one day, the dates across
// two, and the years when those differ.
export function formatHold(fromMs: number, toMs: number, timeZone: string): string {
  const zone = pickMessageZone(timeZone, 'UTC');
  const from = splitDateParts(fromMs, zone);
  const to = splitDateParts(toMs, zone);
  const isSameYear = from.year === to.year;
  const isSameDay = isSameYear && from.month === to.month && from.day === to.day;

  const formatEnd = (parts: typeof from) => {
    const time = `${parts.hour}:${parts.minute}`;
    const year = isSameYear ? '' : ` ${parts.year}`;

    return isSameDay ? time : `${parts.day} ${parts.month}${year} ${time}`;
  };

  return `You were held from ${formatEnd(from)} to ${formatEnd(to)} (${formatGap(toMs - fromMs)}).`;
}
