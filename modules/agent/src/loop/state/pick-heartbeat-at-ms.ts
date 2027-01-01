import { pickIdleSinceMs } from './pick-idle-since-ms.ts';
import type { LoopRecord } from './types.ts';

// When the thread's heartbeat falls due, or null while the thread isn't idle or has none.
export function pickHeartbeatAtMs(
  records: readonly LoopRecord[],
  afterMs: number | null,
): number | null {
  const idleSinceMs = pickIdleSinceMs(records);

  // A wait past what a time can hold falls due at the last time there is.
  return afterMs === null || idleSinceMs === null
    ? null
    : Math.min(idleSinceMs + afterMs, Number.MAX_SAFE_INTEGER);
}
