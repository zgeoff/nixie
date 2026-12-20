import type { Deliver } from '@heynixie/agent';
import type { JsonObject, WriteTx } from '@heynixie/kernel';
import { pickNextFire } from '@heynixie/timers';
import type { DueResult, DueSlots, DueTime } from '@heynixie/timers';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { JOB_SUBJECT_TYPE } from '../constants.ts';
import { pickJobDueFire } from '../schedule/pick-job-due-fire.ts';
import type { JobDueFire, JobSkipReason } from '../schedule/pick-job-due-fire.ts';
import { readJobRow } from '../state/read-job-row.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { ArmedTimer, JobRow, TasksScope, Timers } from '../types.ts';
import { readJobRunLimits } from './read-job-run-limits.ts';
import type { RunLimitPorts } from './read-job-run-limits.ts';
import { readLastMessageAtMs } from './read-last-message-at-ms.ts';
import type { QuietPorts } from './read-last-message-at-ms.ts';
import { readZonedNext } from './read-zoned-next.ts';
import { writeNextTimer } from './write-next-timer.ts';
import type { ZonedNextTimer } from './write-next-timer.ts';
import { writeRunOpen } from './write-run-open.ts';
import { WAIT_KEY_PART, writeSlotWait } from './write-slot-wait.ts';
import { writeSpentEnd } from './write-spent-end.ts';
import { writeUnpricedNotice } from './write-unpriced-notice.ts';

export interface JobDuePorts extends RunLimitPorts, QuietPorts {
  readonly timers: Timers;
  readonly readZone: () => string;
  readonly deliver: Deliver;
}

const DONE: DueResult = { kind: 'done' };

// Runs in the timer's own transaction, so the run it opens, its record and the next timer commit
// with the timer's own fired mark, or none of them do.
export async function runJobDue(
  ports: JobDuePorts,
  tx: WriteTx<TasksScope>,
  due: DueTime,
): Promise<DueResult> {
  const jobID = due.payload['jobID'];
  const row = typeof jobID === 'string' ? await readJobRow(tx, jobID) : null;

  // A timer the job no longer holds, such as one armed before an unschedule, does nothing.
  if (row === null || row.state !== 'scheduled' || row.armed_key !== due.key) {
    return DONE;
  }

  const next = readZonedNext(row, ports.readZone());

  const step = pickJobDueFire({
    jobID: next.jobID,
    timing: next.timing,
    zone: next.zone,
    afterMs: row.after_ms,
    nowMs: tx.nowMs,
    lastMessageAtMs: await readLastMessageAtMs(tx, ports, next.timing),
  });

  return writeStep(tx, ports, { row, next, due, step });
}

interface DueStep {
  readonly row: JobRow;
  readonly next: Omit<ZonedNextTimer, 'afterMs'>;
  readonly due: DueTime;
  readonly step: JobDueFire;
}

function writeStep(
  tx: WriteTx<TasksScope>,
  ports: JobDuePorts,
  dueStep: DueStep,
): Promise<DueResult> {
  const row = dueStep.row;
  const next = dueStep.next;

  return match(dueStep.step)
    .returnType<Promise<DueResult>>()
    .with({ kind: 'none' }, () =>
      dueStep.due.key.includes(WAIT_KEY_PART)
        ? writeLostWait(tx, ports.timers, { row, next, slotMs: readWaitSlotMs(dueStep.due) })
        : Promise.resolve({ kind: 'retry', reason: 'the slot is not due yet' }),
    )
    .with({ kind: 'wait' }, async (wait) => {
      await writeSlotWait(tx, ports.timers, row, {
        slot: wait.slot,
        retryAtMs: wait.retryAtMs,
      });

      return DONE;
    })
    .with({ kind: 'skip' }, async (skip) => {
      await writeSkip(tx, ports.timers, { row, next, slots: skip, reason: skip.reason });

      return DONE;
    })
    .with({ kind: 'fire' }, (fire) => writeFire(tx, ports, { row, next, slots: fire }))
    .exhaustive();
}

interface SlotStep {
  readonly row: JobRow;
  readonly next: Omit<ZonedNextTimer, 'afterMs'>;
  readonly slots: DueSlots;
}

interface LostWait extends Pick<SlotStep, 'row' | 'next'> {
  readonly slotMs: number;
}

// A zone move can leave a waiting slot no longer one of the job's slots, which counts as skipped.
// The job's next slot then waits under the same rule, on a key of its own, since it can share the
// local time of one that fired.
async function writeLostWait(
  tx: WriteTx<TasksScope>,
  timers: Timers,
  lost: LostWait,
): Promise<DueResult> {
  const row = lost.row;
  const slot = pickNextFire(row.job_id, lost.next.timing, row.after_ms, lost.next.zone);

  const armed =
    slot === null
      ? await writeLostRearm(tx, timers, lost)
      : await writeSlotWait(tx, timers, row, {
          slot,
          retryAtMs: slot.scheduledFor,
        });

  await appendJobEvent(tx, row, {
    kind: 'tasks.skipped',
    clear: { slotMs: lost.slotMs, missedCount: 0, reason: 'not-a-slot', armed: { ...armed } },
  });

  await writeSpentEnd(tx, row, armed);

  return DONE;
}

// A schedule with no slot left arms nothing, so the job is spent.
async function writeLostRearm(
  tx: WriteTx<TasksScope>,
  timers: Timers,
  lost: LostWait,
): Promise<ArmedTimer> {
  const armed = await writeNextTimer(tx, timers, { ...lost.next, afterMs: lost.row.after_ms });

  await tx.append({
    kind: 'tasks.rearmed',
    subject: { type: JOB_SUBJECT_TYPE, id: lost.row.job_id },
    clear: { armed: { ...armed } },
  });

  return armed;
}

type JobEventDraft =
  | {
      readonly kind: 'tasks.fired' | 'tasks.skipped';
      readonly clear: JsonObject;
    }
  | { readonly kind: 'tasks.unscheduled' };

async function appendJobEvent(
  tx: WriteTx<TasksScope>,
  row: JobRow,
  draft: JobEventDraft,
): Promise<void> {
  await tx.append({
    kind: draft.kind,
    subject: { type: JOB_SUBJECT_TYPE, id: row.job_id },
    clear: 'clear' in draft ? draft.clear : {},
  });
}

// The slot a wait timer waits for, which its payload carries.
function readWaitSlotMs(due: DueTime): number {
  const slotMs = due.payload['slotMs'];

  invariant(typeof slotMs === 'number', `wait timer ${due.key} names no slot`);

  return slotMs;
}

// Why a slot ran nothing: its schedule ruled it out, or the job's task couldn't take it.
type SlotSkipReason = JobSkipReason | 'still-running' | 'task-held';

async function writeSkip(
  tx: WriteTx<TasksScope>,
  timers: Timers,
  step: SlotStep & { readonly reason: SlotSkipReason },
): Promise<void> {
  const armed = await writeNextTimer(tx, timers, {
    ...step.next,
    afterMs: step.slots.slot.scheduledFor,
  });

  await appendJobEvent(tx, step.row, {
    kind: 'tasks.skipped',
    clear: {
      slotMs: step.slots.slot.scheduledFor,
      missedCount: step.slots.missedCount,
      reason: step.reason,
      armed: { ...armed },
    },
  });

  await writeSpentEnd(tx, step.row, armed);
}

const UNPRICED_RETRY: DueResult = {
  kind: 'retry',
  reason: 'the run has a dollar limit and the task model has no prices',
};

// A job's runs share one task, so a slot that comes due while a run still works is skipped, as v1
// did, and a busy job builds no backlog. An unpriced dollar limit leaves the slot due, so the timer
// tries again and the run opens metered once prices are set.
async function writeFire(
  tx: WriteTx<TasksScope>,
  ports: JobDuePorts,
  step: SlotStep,
): Promise<DueResult> {
  const task = await readTaskRow(tx, step.row.task_id);

  // The job's task ended outside the job, so the job can run no more.
  if (task === null || !['running', 'idle', 'limited'].includes(task.state)) {
    await appendJobEvent(tx, step.row, { kind: 'tasks.unscheduled' });

    return DONE;
  }

  if (task.state !== 'idle') {
    const reason = task.state === 'limited' ? 'task-held' : 'still-running';

    await writeSkip(tx, ports.timers, { ...step, reason });

    return DONE;
  }

  const limits = await readJobRunLimits(tx, ports, step.row);

  // The notice's key is the slot's, so each retry of the slot tells the main thread nothing new.
  if (limits.kind === 'unpriced') {
    await writeUnpricedNotice(tx, ports.deliver, step.row, step.slots.slot.scheduledFor);

    return UNPRICED_RETRY;
  }

  const armed = await writeNextTimer(tx, ports.timers, {
    ...step.next,
    afterMs: step.slots.slot.scheduledFor,
  });

  const slot = {
    slotMs: step.slots.slot.scheduledFor,
    missedCount: step.slots.missedCount,
    armed: { ...armed },
  };

  await appendJobEvent(tx, step.row, {
    kind: 'tasks.fired',
    clear: { ...slot, taskID: task.task_id, limits: { ...limits.limits } },
  });

  await writeRunOpen(tx, { taskID: task.task_id, jobID: step.row.job_id });

  return DONE;
}
