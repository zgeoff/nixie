import type { ReadTx } from '@heynixie/kernel';
import { readTimer } from '../timers/read-timer.ts';
import type { TimersScope } from '../types.ts';
import { readRepeat, readRepeatContentIfWhole } from './read-repeat.ts';

// The saved occurrence may differ from the one a new evaluation of the schedule would choose.
export async function readTimingForUpgrade(tx: ReadTx<TimersScope>, key: string) {
  const repeat = await readRepeat(tx.db, key);

  if (repeat === undefined) {
    const timer = await readTimer(tx.db, key);

    return timer?.state === 'pending'
      ? { kind: 'at' as const, at: timer.dueAtMs, nextTryAtMs: timer.nextTryAtMs }
      : null;
  }

  const content = await readRepeatContentIfWhole(tx, repeat);

  if (content === null) {
    return null;
  }

  const timer = repeat.timer_key === null ? undefined : await readTimer(tx.db, repeat.timer_key);

  return {
    kind: 'repeat' as const,
    schedule: content.schedule,
    progress: {
      afterMs: repeat.after_ms,
      handledKey: repeat.handled_key,
      slotMs: repeat.slot_ms,
      zone: repeat.zone,
      dueAtMs: timer?.state === 'pending' ? timer.dueAtMs : null,
      nextTryAtMs: timer?.state === 'pending' ? timer.nextTryAtMs : null,
      timerKey: repeat.timer_key,
      isPostponed: repeat.is_postponed === 1,
    },
  };
}
