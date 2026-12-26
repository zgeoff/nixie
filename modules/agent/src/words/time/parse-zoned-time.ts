import { renderZonedTime } from './render-zoned-time.ts';

export type ParsedTime =
  | { readonly kind: 'time'; readonly atMs: number }
  | { readonly kind: 'invalid'; readonly message: string };

const ZONED_TIME =
  /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})T(?<hour>\d{2}):(?<minute>\d{2})(?::(?<second>\d{2})(?:\.(?<fraction>\d{1,3}))?)?(?<offset>Z|[+-]\d{2}:\d{2}(?::\d{2})?)?(?: \((?<weekday>[A-Za-z]+)\))?$/u;

const HOUR_MS = 3_600_000;

// Reads a time the model wrote as ISO 8601, to the millisecond. Without an offset it is a wall time
// in the zone: a time the clocks skip, or one they pass twice, is refused rather than guessed. A
// weekday in brackets must match the date written, which catches a date the model worked out wrong.
export function parseZonedTime(text: string, zone: string): ParsedTime {
  const groups = ZONED_TIME.exec(text)?.groups;

  if (groups === undefined) {
    return {
      kind: 'invalid',
      message: `must be a date and time such as 2027-01-01T09:00, read in ${zone}`,
    };
  }

  const wall = pickWallTime(groups);
  const offset = groups['offset'];
  const offsetMs = offset === undefined ? 0 : parseOffsetMs(offset);

  if (wall === null || Math.abs(offsetMs) >= 24 * HOUR_MS) {
    return { kind: 'invalid', message: 'names a date, time or offset that does not exist' };
  }

  const weekday = groups['weekday'];

  if (weekday !== undefined && pickWeekday(wall.dateMs) !== weekday) {
    return { kind: 'invalid', message: "gives a weekday that is not the date's weekday" };
  }

  return offset === undefined
    ? pickWallMoment(wall.wallMs, zone)
    : { kind: 'time', atMs: wall.wallMs - offsetMs };
}

interface WallTime {
  // The written date and time as if it were UTC.
  readonly wallMs: number;

  // The written date at midnight, as if it were UTC.
  readonly dateMs: number;
}

// The written fields as one time, or null when a field is out of range, such as minute 75 or
// 30 February. Date.UTC reads years 0 to 99 as 1900 to 1999, so the year is set on its own.
function pickWallTime(groups: Readonly<Record<string, string | undefined>>): WallTime | null {
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = [
    groups['year'],
    groups['month'],
    groups['day'],
    groups['hour'],
    groups['minute'],
    groups['second'] ?? '0',
  ].map(Number);

  const milliseconds = Number((groups['fraction'] ?? '').padEnd(3, '0'));

  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const date = new Date(0);

  date.setUTCFullYear(year, month - 1, day);

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  const dateMs = date.getTime();

  return {
    dateMs,
    wallMs: dateMs + hour * HOUR_MS + minute * 60_000 + second * 1000 + milliseconds,
  };
}

function parseOffsetMs(offset: string): number {
  if (offset === 'Z') {
    return 0;
  }

  const sign = offset.startsWith('-') ? -1 : 1;
  const [hours = 0, minutes = 0, seconds = 0] = offset.slice(1).split(':').map(Number);

  if (minutes > 59 || seconds > 59) {
    return Number.POSITIVE_INFINITY;
  }

  return sign * (hours * HOUR_MS + minutes * 60_000 + seconds * 1000);
}

function pickWeekday(dateMs: number): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' }).format(dateMs);
}

// The instants whose wall time in the zone is the one written. A zone's offset changes at most once
// in a day and a half, so the offsets around the wall time cover every candidate.
function pickWallMoment(wallMs: number, zone: string): ParsedTime {
  const offsets = new Set([-36, 0, 36].map((hours) => getOffsetMs(wallMs + hours * HOUR_MS, zone)));

  const instants = [...offsets]
    .map((offsetMs) => wallMs - offsetMs)
    .filter((atMs) => getOffsetMs(atMs, zone) === wallMs - atMs);

  const [only] = instants;

  if (only === undefined) {
    return {
      kind: 'invalid',
      message: `is skipped when clocks change in ${zone}; pick another time`,
    };
  }

  if (instants.length > 1) {
    return {
      kind: 'invalid',
      message: `happens twice when clocks change in ${zone}; add the UTC offset you mean`,
    };
  }

  return { kind: 'time', atMs: only };
}

const RENDERED_OFFSET = /(?<offset>[+-]\d{2}:\d{2}(?::\d{2})?) \(/u;

function getOffsetMs(atMs: number, zone: string): number {
  const offset = RENDERED_OFFSET.exec(renderZonedTime(atMs, zone))?.groups?.['offset'] ?? '+00:00';

  return parseOffsetMs(offset);
}
