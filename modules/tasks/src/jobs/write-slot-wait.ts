import type { WriteTx } from '@heynixie/kernel';
import type { NextFire } from '@heynixie/scheduling';
import invariant from 'tiny-invariant';
import { JOB_SUBJECT_TYPE } from '../constants.ts';
import type { ArmedTimer, JobRow, JobTimers, TasksScope } from '../types.ts';

export interface SlotWait {
  readonly slot: NextFire;
  readonly retryAtMs: number;
}

// The part of a timer key that marks a slot waiting for a quiet conversation.
export const WAIT_KEY_PART = '/idle/';

// A waiting slot arms its own timer for when it looks again, never the timer's backoff.
export async function writeSlotWait(
  tx: WriteTx<TasksScope>,
  timers: JobTimers,
  row: JobRow,
  wait: SlotWait,
): Promise<ArmedTimer> {
  const key = `${wait.slot.dedupeKey}${WAIT_KEY_PART}${String(wait.retryAtMs)}`;

  const result = await timers.at(tx.wired, {
    key,
    dueAtMs: wait.retryAtMs,
    payload: { jobID: row.job_id, slotMs: wait.slot.scheduledFor },
  });

  invariant(result.kind !== 'already-fired', `job ${row.job_id} waited past its own retry`);

  const armed = { key, dueAtMs: wait.retryAtMs, zone: null };

  await tx.append({
    kind: 'tasks.waited',
    subject: { type: JOB_SUBJECT_TYPE, id: row.job_id },
    clear: {
      slotMs: wait.slot.scheduledFor,
      armed: { ...armed },
    },
  });

  return armed;
}
