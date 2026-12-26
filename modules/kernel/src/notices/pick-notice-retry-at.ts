const RETRY_DELAYS_MS = [30_000, 120_000, 480_000, 1_800_000] as const;

// A notice is never dropped for waiting: after the schedule runs out it is tried every 30 minutes.
export function pickNoticeRetryAt(atMs: number, attempts: number): number {
  const delayMs =
    RETRY_DELAYS_MS[Math.min(Math.max(attempts, 1), RETRY_DELAYS_MS.length) - 1] ?? 1_800_000;

  return atMs + delayMs;
}
