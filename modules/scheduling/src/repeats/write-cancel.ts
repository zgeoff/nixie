import type { WriteTx } from '@heynixie/kernel';
import { repeatEventKinds, repeatSubjectType } from '../constants.ts';
import { writeTimerCancel } from '../timers/write-timer-cancel.ts';
import type { CancelTimer, SchedulingScope } from '../types.ts';
import { readRepeat } from './read-repeat.ts';

// Cancels what a key names: a repeat with its next timer, or a single timer.
export async function writeCancel(tx: WriteTx<SchedulingScope>, key: string): Promise<CancelTimer> {
  const repeat = await readRepeat(tx.db, key);

  if (repeat === undefined) {
    return writeTimerCancel(tx, key);
  }

  if (repeat.timer_key !== null) {
    await writeTimerCancel(tx, repeat.timer_key);
  }

  await tx.append({
    kind: repeatEventKinds.ended,
    subject: { type: repeatSubjectType, id: key },
  });

  return { kind: 'cancelled' };
}
