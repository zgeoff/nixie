const MINUTE_MS = 60_000;
const MOST_AHEAD_MS = 30 * 24 * 60 * MINUTE_MS;

// A time to ask again lies 1 minute to 30 days ahead, and before the action's own deadline, because
// an answer after it would find nothing left to do.
export function isLaterAllowed(nowMs: number, untilMs: number, deadlineMs: number | null): boolean {
  const aheadMs = untilMs - nowMs;

  return (
    aheadMs >= MINUTE_MS &&
    aheadMs <= MOST_AHEAD_MS &&
    (deadlineMs === null || untilMs < deadlineMs)
  );
}
