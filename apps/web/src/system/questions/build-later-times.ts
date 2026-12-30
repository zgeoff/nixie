import invariant from 'tiny-invariant';
import { buildZonedInstant } from './build-zoned-instant.ts';

export interface LaterTime {
  readonly label: string;
  readonly atMs: number;
}

// The times that an app sets for a card to be put off to.
export interface LaterSettings {
  readonly afterMinutes: number;

  // on a 24-hour clock, such as 18:00
  readonly eveningAt: string;
  readonly morningAt: string;
}

const MINUTE_MS = 60_000;
const DEFAULTS: LaterSettings = { afterMinutes: 60, eveningAt: '18:00', morningAt: '08:00' };

// The times a card offers to ask again, on the clock of the zone nixie is set to: in a while, this
// evening, which becomes tomorrow's once this one has passed, and tomorrow morning.
export function buildLaterTimes(
  nowMs: number,
  zone: string,
  settings: LaterSettings = DEFAULTS,
): readonly LaterTime[] {
  const today = getZonedDay(nowMs, zone);

  const next = new Date(Date.UTC(today.year, today.month - 1, today.day + 1));

  const tomorrow = {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  };

  const eveningAt = parseClock(settings.eveningAt);
  const evening = buildZonedInstant({ ...today, ...eveningAt }, zone);
  const isEveningAhead = evening > nowMs;

  return [
    {
      label: formatWait(settings.afterMinutes),
      atMs: nowMs + settings.afterMinutes * MINUTE_MS,
    },
    {
      label: isEveningAhead ? 'This evening' : 'Tomorrow evening',
      atMs: isEveningAhead ? evening : buildZonedInstant({ ...tomorrow, ...eveningAt }, zone),
    },
    {
      label: 'Tomorrow morning',
      atMs: buildZonedInstant({ ...tomorrow, ...parseClock(settings.morningAt) }, zone),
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

interface ClockTime {
  readonly hours: number;
  readonly minutes: number;
}

function parseClock(text: string): ClockTime {
  const groups = /^(?<hours>[01]\d|2[0-3]):(?<minutes>[0-5]\d)$/u.exec(text)?.groups;

  invariant(groups !== undefined, `${text} is no time on a 24-hour clock, such as 18:00`);

  return { hours: Number(groups['hours']), minutes: Number(groups['minutes']) };
}

function formatWait(minutes: number): string {
  if (minutes % 60 !== 0) {
    return minutes === 1 ? 'In 1 minute' : `In ${String(minutes)} minutes`;
  }

  return minutes === 60 ? 'In 1 hour' : `In ${String(minutes / 60)} hours`;
}
