import type { WriteTx } from '@heynixie/core';
import { JOB_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../constants.ts';
import { readJobRow } from '../state/read-job-row.ts';
import type { RunEndState, TaskEndedOpen, TaskRestedOpen } from '../types.ts';

export interface RunEnd {
  readonly taskID: string;
  readonly jobID: string;
  readonly state: RunEndState;

  // The hop of the report the run's end delivered, absent when it sent none.
  readonly reportHop?: number | undefined;
}

// A run of a job's task rests the task, and opens the run of a slot that came due meanwhile. Once
// the job has no slot left, the run ends the task instead.
export function writeRunEnd(tx: WriteTx, end: RunEnd): void {
  const job = readJobRow(tx, end.jobID);
  const subject = { type: TASK_SUBJECT_TYPE, id: end.taskID };
  const queuedSlotMs = job?.queued_slot_ms ?? null;

  if (job === null || (job.state !== 'scheduled' && queuedSlotMs === null)) {
    const open: TaskEndedOpen =
      end.reportHop === undefined
        ? { state: end.state }
        : { state: end.state, reportHop: end.reportHop };

    tx.append({ kind: 'tasks.ended', subject, open: { ...open }, payload: {} });

    return;
  }

  const rested: TaskRestedOpen =
    end.reportHop === undefined
      ? { state: end.state }
      : { state: end.state, reportHop: end.reportHop };

  tx.append({ kind: 'tasks.rested', subject, open: { ...rested }, payload: {} });

  if (queuedSlotMs !== null) {
    tx.append({
      kind: 'tasks.fired',
      subject: { type: JOB_SUBJECT_TYPE, id: end.jobID },
      open: {
        slotMs: queuedSlotMs,
        missedCount: 0,
        taskID: end.taskID,
        armed: { key: job.armed_key, dueAtMs: job.next_fire_at_ms },
      },
      payload: {},
    });
  }
}
