import { formatZoneCity } from './format-zone-city.ts';
import { pickMessageZone } from './pick-message-zone.ts';

// When something happened outside the conversation, as v1 wrote it: "Tue 14 Oct, 10:03, Sydney". It
// uses British names, which shorten September to "Sept", and never gives the year.
export function formatEventTime(atMs: number, timeZone: string): string {
  const zone = pickMessageZone(timeZone, 'UTC');

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(atMs);

  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';

  return `${getPart('weekday')} ${getPart('day')} ${getPart('month')}, ${getPart('hour')}:${getPart('minute')}, ${formatZoneCity(zone)}`;
}
