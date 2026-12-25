const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_HOURS = 24;

// How long after its time something came, in its two largest units, such as: 2 hours 5 minutes.
export function formatLateness(lateMs: number): string {
  const minutes = Math.max(1, Math.floor(lateMs / MINUTE_MS));
  const hours = Math.floor(minutes / HOUR_MINUTES);
  const days = Math.floor(hours / DAY_HOURS);

  if (days > 0) {
    return joinUnits(formatCount(days, 'day'), hours % DAY_HOURS, 'hour');
  }

  return hours > 0
    ? joinUnits(formatCount(hours, 'hour'), minutes % HOUR_MINUTES, 'minute')
    : formatCount(minutes, 'minute');
}

function joinUnits(first: string, rest: number, unit: string): string {
  return rest === 0 ? first : `${first} ${formatCount(rest, unit)}`;
}

function formatCount(count: number, unit: string): string {
  return `${count} ${unit}${count === 1 ? '' : 's'}`;
}
