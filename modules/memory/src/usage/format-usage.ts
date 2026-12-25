import type { UsageTable } from '../types.ts';

// Such as: came up 14 times (9 in searches, 5 by itself), last 3 days ago
export function formatUsage(usage: UsageTable | null, nowMs: number): string {
  const searches = usage?.searches ?? 0;
  const byItself = (usage?.triggers ?? 0) + (usage?.related ?? 0);
  const total = searches + byItself;
  const lastAtMs = usage?.last_at_ms ?? null;

  if (total === 0 || lastAtMs === null) {
    return 'never came up';
  }

  const ways = [
    ...(searches === 0 ? [] : [`${searches} in searches`]),
    ...(byItself === 0 ? [] : [`${byItself} by itself`]),
  ].join(', ');

  return `came up ${total} ${total === 1 ? 'time' : 'times'} (${ways}), last ${formatAgo(nowMs - lastAtMs)}`;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const UNITS = [
  ['year', 365 * DAY_MS],
  ['month', 30 * DAY_MS],
  ['week', 7 * DAY_MS],
  ['day', DAY_MS],
  ['hour', HOUR_MS],
  ['minute', MINUTE_MS],
] as const;

function formatAgo(elapsedMs: number): string {
  const unit = UNITS.find(([, unitMs]) => elapsedMs >= unitMs);

  if (unit === undefined) {
    return 'just now';
  }

  const [name, unitMs] = unit;
  const count = Math.floor(elapsedMs / unitMs);

  return `${count} ${name}${count === 1 ? '' : 's'} ago`;
}
