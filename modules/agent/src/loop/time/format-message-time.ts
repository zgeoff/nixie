import { pickMessageZone } from './pick-message-zone.ts';
import { splitDateParts } from './split-date-parts.ts';

// A message's time as v1 showed it to the model, in the zone it was sent from, or else the
// owner's, with the year only when it is not the current one there: "Tue 13 Oct, 14:05, Sydney".
export function formatMessageTime(
  atMs: number,
  zone: string,
  nowMs: number,
  sentFrom?: unknown,
): string {
  const shown = pickMessageZone(sentFrom, pickMessageZone(zone, 'UTC'));
  const sent = splitDateParts(atMs, shown);
  const year = sent.year === splitDateParts(nowMs, shown).year ? '' : ` ${sent.year}`;

  return `${sent.weekday} ${sent.day} ${sent.month}${year}, ${sent.hour}:${sent.minute}, ${formatZoneCity(shown)}`;
}

function formatZoneCity(zone: string): string {
  return (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ');
}
