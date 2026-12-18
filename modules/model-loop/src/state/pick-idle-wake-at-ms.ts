import type { IdleWake } from '@heynixie/agent';
import { pickIdleSinceMs } from './pick-idle-since-ms.ts';
import type { LoopRecord } from './types.ts';

// When the thread's idle wake falls due, or null while the thread isn't idle or sets no idle wake.
export function pickIdleWakeAtMs(
  records: readonly LoopRecord[],
  idleWake: IdleWake | undefined,
): number | null {
  const idleSinceMs = pickIdleSinceMs(records);

  return idleWake === undefined || idleSinceMs === null ? null : idleSinceMs + idleWake.afterMs;
}
