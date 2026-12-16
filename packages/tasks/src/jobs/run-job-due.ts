import type { WriteTx } from '@heynixie/core';
import { match } from 'ts-pattern';
import { JOB_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { pickDueFire } from '../schedule/pick-due-fire.ts';
import type { DueSlots, SkipReason } from '../schedule/pick-due-fire.ts';
import { parseTriggerColumn } from '../state/parse-trigger-column.ts';
import { readJobRow } from '../state/read-job-row.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type {
  ArmedTimer,
  Due,
  DueResult,
  JobRow,
  ReadLastOwnerMessageAtMs,
  TaskEndedOpen,
  Timers,
} from '../types.ts';
import { resolveZone } from './resolve-zone.ts';
import { writeNextTimer } from './write-next-timer.ts';
import type { NextTimer } from './write-next-timer.ts';

export interface JobDuePorts {
  readonly timers: Timers;
  readonly ownerZone: string;
  readonly readLastOwnerMessageAtMs: ReadLastOwnerMessageAtMs;
}

const DONE: DueResult = { kind: 'done' };

// Runs in scheduling's transaction for the timer, so the run it opens, its record and the next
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
      // Built from the slot's own key, so a run of waits never grows the key.
      const slotKey = due.key.split('/idle/')[0] ?? due.key;
      const key = `${slotKey}/idle/${wait.retryAtMs}`;

      ports.timers.at(tx, { key, topic: due.topic, dueAtMs: wait.retryAtMs, payload: due.payload });

      appendJobEvent(tx, row, 'tasks.waited', { armed: { key, dueAtMs: wait.retryAtMs } });

      return DONE;
    })
    .with({ kind: 'skip' }, (skip) => {
      writeSkip(tx, ports.timers, { row, next, slots: skip, reason: skip.reason });

      return DONE;
    })
    .with({ kind: 'fire' }, (fire) => {
      writeFire(tx, ports.timers, { row, next, slots: fire });

      return DONE;
    })
    .exhaustive();
}

function appendJobEvent(
  tx: WriteTx,
  row: JobRow,
  kind: 'tasks.fired' | 'tasks.skipped' | 'tasks.queued' | 'tasks.waited',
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
  step: SlotStep & { readonly reason: SkipReason },
): void {
  const armed = writeNextTimer(tx, timers, { ...step.next, afterMs: step.slots.slot.scheduledFor });

  appendJobEvent(tx, step.row, 'tasks.skipped', {
    slotMs: step.slots.slot.scheduledFor,
    missedCount: step.slots.missedCount,
    reason: step.reason,
    armed: { ...armed },
  });

  writeSpentEnd(tx, step.row, armed);
}

// A job with no slot left ends its idle task, so cleanup erases the task's transcript.
function writeSpentEnd(tx: WriteTx, row: JobRow, armed: ArmedTimer): void {
  if (armed.key !== null || readTaskRow(tx, row.task_id)?.state !== 'idle') {
    return;
  }

  const open: TaskEndedOpen = { state: 'done' };

  tx.append({
    kind: 'tasks.ended',
    subject: { type: TASK_SUBJECT_TYPE, id: row.task_id },
    open: { ...open },
    payload: {},
  });
}

// A job's runs share one task, so a slot that comes due while a run works waits for that run to
// end, as v1 ran the newest unread fire of a definition's task.
function writeFire(tx: WriteTx, timers: Timers, step: SlotStep): void {
  const task = readTaskRow(tx, step.row.task_id);

  // The job's task ended outside the job, so the job can run no more.
  if (task?.state !== 'running' && task?.state !== 'idle') {
    tx.append({
      kind: 'tasks.unscheduled',
      subject: { type: JOB_SUBJECT_TYPE, id: step.row.job_id },
      payload: {},
    });

    return;
  }

  const armed = writeNextTimer(tx, timers, { ...step.next, afterMs: step.slots.slot.scheduledFor });

  const slot = {
    slotMs: step.slots.slot.scheduledFor,
    missedCount: step.slots.missedCount,
    armed: { ...armed },
  };

  if (task.state === 'running') {
    appendJobEvent(tx, step.row, 'tasks.queued', slot);

    return;
  }

  appendJobEvent(tx, step.row, 'tasks.fired', { ...slot, taskID: task.task_id });
}
