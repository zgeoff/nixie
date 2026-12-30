import { BROWSER_WAIT_MS, MINUTE_MS } from '../constants.ts';
import type { CallRow } from '../types.ts';

// Whether a live call went uncharged for longer than it waits for its browser. While nixie runs, each
// minute is charged as it starts, so a gap this long means that nixie was off or its clock jumped.
export function hasMissedMinute(
  call: Pick<CallRow, 'live_at_ms' | 'minutes'>,
  nowMs: number,
): boolean {
  return (
    call.live_at_ms !== null &&
    nowMs - (call.live_at_ms + call.minutes * MINUTE_MS) > BROWSER_WAIT_MS
  );
}
