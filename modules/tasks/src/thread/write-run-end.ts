import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { writeQueuedSlot } from '../jobs/write-queued-slot.ts';
import type { QueuedSlotPorts } from '../jobs/write-queued-slot.ts';
import { readJobRow } from '../state/read-job-row.ts';
import type { RunEndState, TaskEndedClear, TasksScope } from '../types.ts';

export interface RunEnd {
  readonly taskID: string;
  readonly jobID: string | null;
  readonly state: RunEndState;

  // The hop of the report the run's end delivered, absent when it sent none.
  readonly reportHop?: number | undefined;
}

// A started task's run ends the task. A run of a job's task rests the task, and judges again a
// slot that came due meanwhile. Once the job has no slot left, the run ends the task instead.
export async function writeRunEnd(
  tx: WriteTx<TasksScope>,
  ports: QueuedSlotPorts,
  end: RunEnd,
): Promise<void> {
  const subject = { type: TASK_SUBJECT_TYPE, id: end.taskID } as const;

  const clear: TaskEndedClear =
    end.reportHop === undefined
      ? { state: end.state }
      : { state: end.state, reportHop: end.reportHop };

  const job = end.jobID === null ? null : await readJobRow(tx, end.jobID);
  const rests = job !== null && (job.state === 'scheduled' || job.queued_slot_ms !== null);

  await ports.runs?.end(tx, end.taskID, { isStop: end.state === 'stopped', rests });

  if (job === null || (job.state !== 'scheduled' && job.queued_slot_ms === null)) {
    await tx.append({ kind: 'tasks.ended', subject, clear: { ...clear } });

    return;
  }

  await tx.append({ kind: 'tasks.rested', subject, clear: { ...clear } });

  const queuedSlotMs = job.queued_slot_ms;

  if (queuedSlotMs !== null) {
    await writeQueuedSlot(tx, ports, { ...job, queued_slot_ms: queuedSlotMs });
  }
}
