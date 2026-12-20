import { buildZonedInstant } from './build-zoned-instant.ts';

export interface LaterTime {
  readonly label: string;
  readonly atMs: number;
}

const HOUR_MS = 3_600_000;
const EVENING_HOURS = 18;
const MORNING_HOURS = 8;

// The times a card offers to ask again, on the clock of the zone nixie is set to: in an hour, this
// evening, which becomes tomorrow's once this one has passed, and tomorrow morning.
export function buildLaterTimes(nowMs: number, zone: string): readonly LaterTime[] {
  const today = getZonedDay(nowMs, zone);

  const next = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));

  const tomorrow = {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  };

  const evening = buildZonedInstant({ ...today, hours: EVENING_HOURS, minutes: 0 }, zone);

  return [
    { label: 'In 1 hour', atMs: nowMs + HOUR_MS },
    {
      label: 'This evening',
      atMs:
        evening > nowMs
          ? evening
          : buildZonedInstant({ ...tomorrow, hours: EVENING_HOURS, minutes: 0 }, zone),
    },
    {
      label: 'Tomorrow morning',
      atMs: buildZonedInstant({ ...tomorrow, hours: MORNING_HOURS, minutes: 0 }, zone),
    },
  ];
}

function getZonedDay(instantMs: number, zone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'numeric',
    timeZone: zone,
    year: 'numeric',
  }).formatToParts(new Date(instantMs));

  const pickPart = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);

  return { year: pickPart('year'), month: pickPart('month'), day: pickPart('day') };
}
