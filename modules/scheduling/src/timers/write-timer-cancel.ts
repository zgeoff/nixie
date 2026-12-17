import type { WriteTx } from '@heynixie/kernel';
import { schedulingEventKinds, timerSubjectType } from '../constants.ts';
import type { CancelTimer, SchedulingScope, TimerCancelledPayload } from '../types.ts';
import { buildTimerReferences } from './build-timer-references.ts';
import { readTimer } from './read-timer.ts';

export async function writeTimerCancel(
  tx: WriteTx<SchedulingScope>,
  key: string,
): Promise<CancelTimer> {
  const existing = await readTimer(tx.db, key);

  if (existing?.state !== 'pending') {
    return { kind: 'not-pending' };
  }

  await tx.append({
    kind: schedulingEventKinds.cancelled,
    subject: { type: timerSubjectType, id: key } as const,
    references: buildTimerReferences(existing.copies),
    payload: { key, setEventID: existing.setEventID } satisfies TimerCancelledPayload,
  });

  return { kind: 'cancelled' };
}
