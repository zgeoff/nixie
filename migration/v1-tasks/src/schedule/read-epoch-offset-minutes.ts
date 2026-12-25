import { isRecord } from '@zgeoff/std';

// The offset of a v1 trigger's zone at the start of 1970, in minutes, which a minute schedule's steps
// count from.
export function readEpochOffsetMinutes(trigger: unknown, ownerZone: string | null): number {
  const schedule = isRecord(trigger) ? trigger['schedule'] : undefined;
  const zone = isRecord(schedule) ? schedule['zone'] : undefined;
  const timeZone = zone === 'owner' ? ownerZone : zone;

  if (typeof timeZone !== 'string') {
    return 0;
  }

  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(0))
    .find((part) => part.type === 'timeZoneName')?.value;

  const match = /GMT(?<sign>[+-])(?<hours>\d{2}):(?<minutes>\d{2})/u.exec(name ?? '');

  if (match === null) {
    return 0;
  }

  const minutes = Number(match.groups?.['hours']) * 60 + Number(match.groups?.['minutes']);

  return match.groups?.['sign'] === '-' ? -minutes : minutes;
}
