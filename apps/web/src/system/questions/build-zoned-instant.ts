export interface WallTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hours: number;
  readonly minutes: number;
}

const DAY_MS = 86_400_000;

// The instant at which the zone's clock reads the wall time. A time that a clock change repeats reads
// as its first instant, and a time that it skips reads as that time moved on by the length of the gap.
export function buildZonedInstant(wall: WallTime, zone: string): number {
  const wallMs = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hours, wall.minutes);
  const before = getZoneOffset(wallMs - DAY_MS, zone);
  const after = getZoneOffset(wallMs + DAY_MS, zone);

  const candidates = [before, after]
    .map((offset) => ({ offset, instant: wallMs - offset }))
    .filter((candidate) => getZoneOffset(candidate.instant, zone) === candidate.offset)
    .map((candidate) => candidate.instant);

  return candidates.length === 0 ? wallMs - before : Math.min(...candidates);
}

// The zone's offset from UTC at an instant, in milliseconds.
function getZoneOffset(instantMs: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    hour: 'numeric',
    hourCycle: 'h23',
    minute: 'numeric',
    month: 'numeric',
    second: 'numeric',
    timeZone: zone,
    year: 'numeric',
  }).formatToParts(new Date(instantMs));

  const pickPart = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);

  const asUTC = Date.UTC(
    pickPart('year'),
    pickPart('month') - 1,
    pickPart('day'),
    pickPart('hour'),
    pickPart('minute'),
    pickPart('second'),
  );

  return asUTC - Math.floor(instantMs / 1000) * 1000;
}
