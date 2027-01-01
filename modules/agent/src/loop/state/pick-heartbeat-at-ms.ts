import { pickIdleSinceMs } from './pick-idle-since-ms.ts';
import type { LoopRecord } from './types.ts';

// When the thread's heartbeat falls due, or null while the thread isn't idle or has none.
export function pickHeartbeatAtMs(
  records: readonly LoopRecord[],
  afterMs: number | null,
): number | null {
  const idleSinceMs = pickIdleSinceMs(records);

  return afterMs === null || idleSinceMs === null ? null : idleSinceMs + afterMs;
}
