import type { WriteTx } from '@heynixie/kernel';
import type { SchedulingScope, SetTimer, TimerDraft } from '../types.ts';
import { buildTimerSetDraft } from './build-timer-set-draft.ts';
import { readTimer } from './read-timer.ts';

// Holds no state: reads the timer table and appends on the caller's transaction.
export async function writeTimerSet(
  tx: WriteTx<SchedulingScope>,
  timer: TimerDraft,
): Promise<SetTimer> {
  const draft = buildTimerSetDraft(timer);

  const existing = await readTimer(tx.db, timer.key);

  if (existing?.state === 'fired') {
    return { kind: 'already-fired' };
  }

  await tx.append(draft);

  return existing === undefined ? { kind: 'set' } : { kind: 'replaced' };
}
