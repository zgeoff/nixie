import { formatZoneCity } from './format-zone-city.ts';
import { pickMessageZone } from './pick-message-zone.ts';
import { splitDateParts } from './split-date-parts.ts';

// A message's time as the model reads it, in the owner's zone. The year comes only when it is not the
// one of nowMs there, or always when nowMs is null, where nothing before it told the year: "Tue 13 Oct, 14:05, Sydney".
export function formatMessageTime(atMs: number, zone: string, nowMs: number | null): string {
  const shown = pickMessageZone(zone, 'UTC');
  const sent = splitDateParts(atMs, shown);
  const knownYear = nowMs === null ? null : splitDateParts(nowMs, shown).year;
  const year = sent.year === knownYear ? '' : ` ${sent.year}`;

  return `${sent.weekday} ${sent.day} ${sent.month}${year}, ${sent.hour}:${sent.minute}, ${formatZoneCity(shown)}`;
}
