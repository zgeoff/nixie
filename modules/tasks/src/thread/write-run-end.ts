import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { readJobRow } from '../state/read-job-row.ts';
import type { RunEndState, TaskEndedClear, TasksScope } from '../types.ts';
import type { TaskRuns } from './create-task-runs.ts';

export interface RunEndPorts {
  // null while the loop lists tasks through a pool.
  readonly runs: TaskRuns | null;
}

export interface RunEnd {
  readonly taskID: string;
  readonly jobID: string | null;
  readonly state: RunEndState;

  // The hop of the report the run's end delivered, absent when it sent none.
  readonly reportHop?: number | undefined;
}

// A started task's run ends the task. A run of a job's task rests the task. Once the job
// has no slot left, the run ends the task instead.
export async function writeRunEnd(
  tx: WriteTx<TasksScope>,
  ports: RunEndPorts,
  end: RunEnd,
): Promise<void> {
  const subject = { type: TASK_SUBJECT_TYPE, id: end.taskID } as const;

  const clear: TaskEndedClear =
    end.reportHop === undefined
      ? { state: end.state }
      : { state: end.state, reportHop: end.reportHop };

  const job = end.jobID === null ? null : await readJobRow(tx, end.jobID);
  const rests = job?.state === 'scheduled';

  await ports.runs?.end(tx, end.taskID, { isStop: end.state === 'stopped', rests });

  await tx.append({
    kind: rests ? 'tasks.rested' : 'tasks.ended',
    subject,
    clear: { ...clear },
  });
}
