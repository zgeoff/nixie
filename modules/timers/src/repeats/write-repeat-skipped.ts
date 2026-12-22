import type { WriteTx } from '@heynixie/kernel';
import { writeTimerCancel } from '../timers/write-timer-cancel.ts';
import type { SkipResult, TimersScope } from '../types.ts';
import { readRepeat, readRepeatContent } from './read-repeat.ts';
import { writeRepeatArmed } from './write-repeat-armed.ts';
import type { ReadZone } from './write-repeat-armed.ts';

export async function writeRepeatSkipped(
  tx: WriteTx<TimersScope>,
  readZone: ReadZone,
  key: string,
): Promise<SkipResult> {
  const repeat = await readRepeat(tx.db, key);

  const slotMs = repeat?.slot_ms ?? null;
  const timerKey = repeat?.timer_key ?? null;

  if (repeat === undefined || slotMs === null || timerKey === null) {
    return { kind: 'not-pending' };
  }

  await writeTimerCancel(tx, timerKey);

  const next = await writeRepeatArmed(tx, readZone, {
    repeat,
    ...(await readRepeatContent(tx, repeat)),
    afterMs: slotMs,
    handledKey: timerKey,
    reason: 'skipped',
  });

  return { kind: 'skipped', skippedMs: slotMs, ...next };
}
