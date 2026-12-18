import type { Deliver } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { JOB_SUBJECT_TYPE } from '../constants.ts';
import type { TaskRuns } from '../thread/create-task-runs.ts';
import type { ArmedTimer, JobRow, JobTimers, TasksScope } from '../types.ts';
import { pickQueuedSlot } from './pick-queued-slot.ts';
import { readJobRunLimits } from './read-job-run-limits.ts';
import type { RunLimitPorts } from './read-job-run-limits.ts';
import { readLastMessageAtMs } from './read-last-message-at-ms.ts';
import type { QuietPorts } from './read-last-message-at-ms.ts';
import { readZonedNext } from './read-zoned-next.ts';
import { writeRunOpen } from './write-run-open.ts';
import { writeSlotWait } from './write-slot-wait.ts';
import { writeSpentEnd } from './write-spent-end.ts';
import { writeUnpricedNotice } from './write-unpriced-notice.ts';

export interface QueuedSlotPorts extends RunLimitPorts, QuietPorts {
  readonly runs: TaskRuns | null;
  readonly readZone: () => string;
  readonly deliver: Deliver;
  readonly timers: JobTimers;
}

// A slot queued while the job's run worked runs once that run ends, if the schedule and zone in
// force now still make it one of the job's slots, or waits for a quiet conversation. Otherwise it
// counts as skipped, as does one whose run would have a dollar limit while the model has no prices.
export async function writeQueuedSlot(
  tx: WriteTx<TasksScope>,
  ports: QueuedSlotPorts,
  job: JobRow & { readonly queued_slot_ms: number },
): Promise<void> {
  const next = readZonedNext(job, ports.readZone());
  const subject = { type: JOB_SUBJECT_TYPE, id: job.job_id } as const;

  const armed: ArmedTimer = {
    key: job.armed_key,
    dueAtMs: job.next_fire_at_ms,
    zone: job.armed_zone,
  };

  const step = pickQueuedSlot({
    jobID: job.job_id,
    trigger: next.trigger,
    zone: next.zone,
    slotMs: job.queued_slot_ms,
    nowMs: tx.nowMs,
    lastMessageAtMs: await readLastMessageAtMs(tx, ports, next.trigger),
  });

  const limits = await readJobRunLimits(tx, ports, job);

  // A slot that could not run unpriced is skipped now, whether or not the owner is talking.
  if (step.kind === 'wait' && limits.kind !== 'unpriced') {
    await writeSlotWait(tx, ports.timers, job, {
      slot: step.slot,
      retryAtMs: step.retryAtMs,
      isQueued: true,
    });

    return;
  }

  const skipReason = match(step)
    .with({ kind: 'not-a-slot' }, { kind: 'none' }, () => 'not-a-slot' as const)
    .with({ kind: 'skip' }, (skip) => skip.reason)
    .with({ kind: 'fire' }, { kind: 'wait' }, () =>
      limits.kind === 'unpriced' ? ('unpriced' as const) : null,
    )
    .exhaustive();

  if (skipReason === 'unpriced') {
    await writeUnpricedNotice(tx, ports.deliver, job, {
      slotMs: job.queued_slot_ms,
      isSkipped: true,
    });
  }

  if (skipReason !== null || limits.kind !== 'limits') {
    await tx.append({
      kind: 'tasks.skipped',
      subject,
      clear: {
        slotMs: job.queued_slot_ms,
        missedCount: 0,
        reason: skipReason,
        armed: { ...armed },
        queued: true,
      },
    });

    await writeSpentEnd(tx, job, armed);

    return;
  }

  await tx.append({
    kind: 'tasks.fired',
    subject,
    clear: {
      slotMs: job.queued_slot_ms,
      missedCount: 0,
      taskID: job.task_id,
      armed: { ...armed },
      limits: { ...limits.limits },
    },
  });

  await writeRunOpen(tx, { taskID: job.task_id, jobID: job.job_id }, ports.runs);
}
