const firstRetryMs = 60_000;
const longestRetryMs = 3_600_000;

// One minute after the first failed attempt, doubling, at most an hour.
export function pickRetryAtMs(attempt: number, nowMs: number): number {
  return nowMs + Math.min(firstRetryMs * 2 ** (attempt - 1), longestRetryMs);
}
