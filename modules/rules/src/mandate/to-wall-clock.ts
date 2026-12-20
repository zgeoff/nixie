export interface WallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly minutes: number;
}

// The date and the minute of the day that a clock on the wall in the zone shows at the instant.
export function toWallClock(atMs: number, zone: string): WallClock {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(atMs));

  const pickPart = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');

  return {
    year: pickPart('year'),
    month: pickPart('month'),
    day: pickPart('day'),
    minutes: pickPart('hour') * 60 + pickPart('minute'),
  };
}
