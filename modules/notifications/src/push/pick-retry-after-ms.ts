const DEFAULT_WAIT_MS = 30_000;
const LONGEST_WAIT_MS = 300_000;

// The wait that a busy push service names, in seconds or as a date.
export function pickRetryAfterMs(header: string | null, nowMs: number): number {
  const text = header?.trim() ?? '';
  const waitMs = /^\d+$/u.test(text) ? Number(text) * 1000 : Date.parse(text) - nowMs;

  return Number.isNaN(waitMs) ? DEFAULT_WAIT_MS : Math.min(Math.max(waitMs, 0), LONGEST_WAIT_MS);
}
