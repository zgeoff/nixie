import { MINUTE_MS } from '../constants.ts';
import type { CallRow } from '../types.ts';
import { hasMissedMinute } from './has-missed-minute.ts';

// How many started minutes the call hasn't been charged for. They count from when it was first live,
// a dropped connection included, but none is owed for the time that nixie was off.
export function countOwedMinutes(
  call: Pick<CallRow, 'live_at_ms' | 'minutes'>,
  nowMs: number,
): number {
  if (call.live_at_ms === null || hasMissedMinute(call, nowMs)) {
    return 0;
  }

  const started = Math.floor(Math.max(0, nowMs - call.live_at_ms) / MINUTE_MS) + 1;

  return Math.max(0, started - call.minutes);
}
