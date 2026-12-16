import type { WriteTx } from '@heynixie/core';
import { match } from 'ts-pattern';
import { JOB_SUBJECT_TYPE } from '../constants.ts';
import { pickDueFire } from '../schedule/pick-due-fire.ts';
import type { DueSlots, SkipReason } from '../schedule/pick-due-fire.ts';
import { parseTriggerColumn } from '../state/parse-trigger-column.ts';
import { readJobRow } from '../state/read-job-row.ts';
import type {
  ArmedTimer,
  Due,
  DueResult,
  JobRow,
  ReadLastOwnerMessageAtMs,
  Timers,
} from '../types.ts';
import { resolveZone } from './resolve-zone.ts';
import { writeJobTask } from './write-job-task.ts';
import { writeNextTimer } from './write-next-timer.ts';
import type { NextTimer } from './write-next-timer.ts';

export interface JobDuePorts {
  readonly timers: Timers;
  readonly ownerZone: string;
  readonly readLastOwnerMessageAtMs: ReadLastOwnerMessageAtMs;
}

const DONE: DueResult = { kind: 'done' };

// Runs in scheduling's transaction for the timer, so the fire's task, its record and the next
// timer commit with the timer's own fired mark, or none of them do.
export function runJobDue(ports: JobDuePorts, tx: WriteTx, due: Due): DueResult {
  const jobID = due.payload['jobID'];
  const row = typeof jobID === 'string' ? readJobRow(tx, jobID) : null;

  // A timer the job no longer holds, such as one armed before an unschedule, does nothing.
  if (row === null || row.state !== 'scheduled' || row.armed_key !== due.key) {
    return DONE;
  }

  const trigger = parseTriggerColumn(row.trigger);
  const next = { jobID: row.job_id, trigger, zone: resolveZone(trigger, ports.ownerZone) };

  const step = pickDueFire({
    ...next,
    afterMs: row.after_ms,
    nowMs: tx.nowMs,
    lastMessageAtMs: ports.readLastOwnerMessageAtMs(tx),
  });

  return match(step)
    .returnType<DueResult>()
    .with({ kind: 'none' }, () => ({ kind: 'retry', reason: 'the slot is not due yet' }))
    .with({ kind: 'wait' }, (wait) => {
      const key = `${due.key}/idle/${wait.retryAtMs}`;

      ports.timers.at(tx, { key, topic: due.topic, dueAtMs: wait.retryAtMs, payload: due.payload });

      appendJobEvent(tx, row, 'tasks.waited', { armed: { key, dueAtMs: wait.retryAtMs } });

      return DONE;
    })
    .with({ kind: 'skip' }, (skip) => {
      writeSkip(tx, ports.timers, { row, next, slots: skip, reason: skip.reason });

      return DONE;
    })
    .with({ kind: 'fire' }, (fire) => writeFire(tx, ports.timers, { row, next, slots: fire }))
    .exhaustive();
}

function appendJobEvent(
  tx: WriteTx,
  row: JobRow,
  kind: 'tasks.fired' | 'tasks.skipped' | 'tasks.waited',
  open: NonNullable<Parameters<WriteTx['append']>[0]['open']>,
): void {
  tx.append({ kind, subject: { type: JOB_SUBJECT_TYPE, id: row.job_id }, open, payload: {} });
}

interface SlotStep {
  readonly row: JobRow;
  readonly next: Omit<NextTimer, 'afterMs'>;
  readonly slots: DueSlots;
}

function writeSkip(
  tx: WriteTx,
  timers: Timers,
  step: SlotStep & { readonly reason: SkipReason | 'still-running' },
): void {
  const armed: ArmedTimer = writeNextTimer(tx, timers, {
    ...step.next,
    afterMs: step.slots.slot.scheduledFor,
  });

  appendJobEvent(tx, step.row, 'tasks.skipped', {
    slotMs: step.slots.slot.scheduledFor,
    missedCount: step.slots.missedCount,
    reason: step.reason,
    armed: { ...armed },
  });
}

// A job runs one task at a time, so a fire while its last task still runs is skipped.
function writeFire(tx: WriteTx, timers: Timers, step: SlotStep): DueResult {
  const running = tx.get(
    "SELECT 1 FROM tasks_items WHERE job_id = ? AND state = 'running'",
    step.row.job_id,
  );

  if (running !== undefined) {
    writeSkip(tx, timers, { ...step, reason: 'still-running' });

    return DONE;
  }

  const taskID = writeJobTask(tx, step.row);

  if (taskID === null) {
    return { kind: 'retry', reason: 'the job name and brief could not be read' };
  }

  const armed = writeNextTimer(tx, timers, { ...step.next, afterMs: step.slots.slot.scheduledFor });

  appendJobEvent(tx, step.row, 'tasks.fired', {
    slotMs: step.slots.slot.scheduledFor,
    missedCount: step.slots.missedCount,
    taskID,
    armed: { ...armed },
  });

  return DONE;
}
