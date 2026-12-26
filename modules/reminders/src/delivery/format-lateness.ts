import { formatGap } from './format-gap.ts';

const onTimeLimitMs = 60_000;

// How late a reminder comes, such as "1 h 39 min", or null for one that comes within a minute.
export function formatLateness(dueAtMs: number, cameAtMs: number): string | null {
  const lateMs = cameAtMs - dueAtMs;

  return lateMs > onTimeLimitMs ? formatGap(lateMs) : null;
}
