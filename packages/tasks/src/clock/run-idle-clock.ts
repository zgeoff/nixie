import type { WorkContext } from '@heynixie/core';
import type { IdleClock } from '../types.ts';
import { formatClockText } from './format-clock-text.ts';
import { isClockDue } from './is-clock-due.ts';

// Wakes the thread with the owner's local time once it has sat idle for the wait. The clock stays
// quiet while a turn is open, a wake waits, or before the thread's first turn. The key names the
// idle period, so a check that runs again before the wake is read adds nothing.
export function runIdleClock(ctx: WorkContext, clock: IdleClock, ownerZone: string): void {
  ctx.transaction((tx) => {
    const idleSinceMs = clock.readIdleSinceMs(tx, clock.threadID);
    const nowMs = ctx.clock.now();

    if (idleSinceMs === null || !isClockDue(idleSinceMs, nowMs, clock.wakeAfterMs)) {
      return;
    }

    clock.wake(tx, {
      threadID: clock.threadID,
      key: `clock:${idleSinceMs}`,
      text: formatClockText(nowMs, ownerZone),
    });
  });
}
