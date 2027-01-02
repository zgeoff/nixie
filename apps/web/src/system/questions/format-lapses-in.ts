const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

// How long a card has left before nobody can answer it, such as "Expires in 3 days".
export function formatLapsesIn(lapsesAtMs: number, nowMs: number): string {
  const leftMs = lapsesAtMs - nowMs;

  if (leftMs <= 0) {
    return 'Expired';
  }

  if (leftMs < MINUTE_MS) {
    return 'Expires in less than a minute';
  }

  if (leftMs < HOUR_MS) {
    return `Expires in ${formatCount(Math.floor(leftMs / MINUTE_MS), 'minute')}`;
  }

  return leftMs < 2 * DAY_MS
    ? `Expires in ${formatCount(Math.floor(leftMs / HOUR_MS), 'hour')}`
    : `Expires in ${formatCount(Math.floor(leftMs / DAY_MS), 'day')}`;
}

function formatCount(count: number, unit: string): string {
  return count === 1 ? `1 ${unit}` : `${String(count)} ${unit}s`;
}
