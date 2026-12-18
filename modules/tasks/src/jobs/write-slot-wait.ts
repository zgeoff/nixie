import type { WriteTx } from '@heynixie/kernel';
import type { NextFire } from '@heynixie/scheduling';
import invariant from 'tiny-invariant';
import { JOB_SUBJECT_TYPE, TASKS_TIMER_TOPIC } from '../constants.ts';
import type { ArmedTimer, JobRow, TasksScope, Timers } from '../types.ts';

export interface SlotWait {
  readonly slot: NextFire;
  readonly retryAtMs: number;

  // The slot was queued behind a run, and the job's next slot was armed meanwhile.
  readonly isQueued: boolean;
}

// The part of a timer key that marks a slot waiting for a quiet conversation.
export const WAIT_KEY_PART = '/idle/';

// A waiting slot arms its own timer for when it looks again, never the timer's backoff. A queued
// slot gives up the next slot's timer until it fires or is skipped, which arms that one again.
export async function writeSlotWait(
  tx: WriteTx<TasksScope>,
  timers: Timers,
  row: JobRow,
  wait: SlotWait,
): Promise<ArmedTimer> {
  const key = `${TASKS_TIMER_TOPIC}/${wait.slot.dedupeKey}${WAIT_KEY_PART}${String(wait.retryAtMs)}`;

  const result = await timers.at(tx.wired, {
    key,
    topic: TASKS_TIMER_TOPIC,
    dueAtMs: wait.retryAtMs,
    payload: { jobID: row.job_id, slotMs: wait.slot.scheduledFor },
  });

  invariant(result.kind !== 'already-fired', `job ${row.job_id} waited past its own retry`);

  if (wait.isQueued && row.armed_key !== null) {
    await timers.cancel(tx.wired, row.armed_key);
  }

  const queued = wait.isQueued ? { queued: true } : {};
  const armed = { key, dueAtMs: wait.retryAtMs, zone: null };

  await tx.append({
    kind: 'tasks.waited',
    subject: { type: JOB_SUBJECT_TYPE, id: row.job_id },
    clear: {
      slotMs: wait.slot.scheduledFor,
      armed: { ...armed },
      ...queued,
    },
  });

  return armed;
}
