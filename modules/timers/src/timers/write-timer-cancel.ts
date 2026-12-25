import type { WriteTx } from '@heynixie/kernel';
import { timerEventKinds, timerSubjectType } from '../constants.ts';
import type { CancelTimer, TimerCancelledPayload, TimersScope } from '../types.ts';
import { readTimer } from './read-timer.ts';

export async function writeTimerCancel(
  tx: WriteTx<TimersScope>,
  key: string,
): Promise<CancelTimer> {
  const existing = await readTimer(tx.db, key);

  if (existing?.state !== 'pending') {
    return { kind: 'not-pending' };
  }

  await tx.append({
    kind: timerEventKinds.cancelled,
    subject: { type: timerSubjectType, id: key } as const,
    copies: existing.copies,
    payload: { key, setEventID: existing.setEventID } satisfies TimerCancelledPayload,
  });

  return { kind: 'cancelled' };
}
