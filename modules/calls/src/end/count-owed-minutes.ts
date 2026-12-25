import { MINUTE_MS } from '../constants.ts';
import type { CallRow } from '../types.ts';

// How many started minutes the call hasn't been charged for. They count from when it was first live,
// a dropped connection included.
export function countOwedMinutes(
  call: Pick<CallRow, 'live_at_ms' | 'minutes'>,
  nowMs: number,
): number {
  if (call.live_at_ms === null) {
    return 0;
  }

  const started = Math.floor(Math.max(0, nowMs - call.live_at_ms) / MINUTE_MS) + 1;

  return Math.max(0, started - call.minutes);
}
