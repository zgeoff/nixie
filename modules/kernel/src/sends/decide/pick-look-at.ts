import { soonestLookMs } from '../constants.ts';

// The service's own time can have passed, or be no time at all, such as a date read as a number.
export function pickLookAt(lookAtMs: number, nowMs: number): number {
  const atMs = Math.ceil(lookAtMs);

  return Number.isSafeInteger(atMs) ? Math.max(atMs, nowMs + soonestLookMs) : nowMs + soonestLookMs;
}
