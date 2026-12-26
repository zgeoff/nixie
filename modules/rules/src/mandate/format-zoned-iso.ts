import { toZoneOffsetMs } from './to-zone-offset-ms.ts';

// An ISO 8601 date and time on the zone's wall clock, with its offset. The seconds truncate, so a
// time that marks a limit never lies past it.
export function formatZonedISO(atMs: number, zone: string): string {
  const offsetMs = toZoneOffsetMs(atMs, zone);

  const local = new Date(atMs + offsetMs).toISOString().slice(0, 19);

  return `${local}${formatOffset(offsetMs)}`;
}

const MINUTE_MS = 60_000;

function formatOffset(offsetMs: number): string {
  const totalMinutes = Math.abs(offsetMs) / MINUTE_MS;
  const hours = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const minutes = String(totalMinutes % 60).padStart(2, '0');

  return `${offsetMs < 0 ? '-' : '+'}${hours}:${minutes}`;
}
