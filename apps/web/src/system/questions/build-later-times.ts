export interface LaterTime {
  readonly label: string;
  readonly atMs: number;
}

const HOUR_MS = 3_600_000;
const EVENING_HOUR = 18;
const MORNING_HOUR = 9;

// When nixie may ask again, in the browser's own zone. This evening gives way to tomorrow's once it has
// passed.
export function buildLaterTimes(now: Date): readonly LaterTime[] {
  const evening = getClockTime(now, 0, EVENING_HOUR);

  return [
    { label: 'In an hour', atMs: now.getTime() + HOUR_MS },
    evening > now.getTime()
      ? { label: 'This evening', atMs: evening }
      : { label: 'Tomorrow evening', atMs: getClockTime(now, 1, EVENING_HOUR) },
    { label: 'Tomorrow morning', atMs: getClockTime(now, 1, MORNING_HOUR) },
  ];
}

function getClockTime(now: Date, days: number, hour: number): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour).getTime();
}
