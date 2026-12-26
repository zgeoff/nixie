import { buildZonedInstant } from './build-zoned-instant.ts';

const LOCAL_TIME =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})T(?<hours>\d{2}):(?<minutes>\d{2})/u;

// The instant a date and time picker's value names on the clock of the zone nixie is set to, or null
// for a value that names no time.
export function parseLocalTime(value: string, zone: string): number | null {
  const groups = LOCAL_TIME.exec(value)?.groups;

  if (groups === undefined) {
    return null;
  }

  return buildZonedInstant(
    {
      year: Number(groups['year']),
      month: Number(groups['month']),
      day: Number(groups['day']),
      hours: Number(groups['hours']),
      minutes: Number(groups['minutes']),
    },
    zone,
  );
}
