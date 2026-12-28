import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { readRun } from '../state/read-run.ts';

// Keeps that what the run said so far is no report, with an empty reply in its place, and gives the
// run as it then stands. It holds for a later judging too, also one that no turn comes before.
export async function writeReplyCleared(
  tx: WriteTx<TasksScope>,
  run: TaskRunRow,
): Promise<TaskRunRow> {
  if (run.reply_event_id === null) {
    return run;
  }

  await tx.append({
    kind: TASK_KINDS.replied,
    subject: { type: TASK_SUBJECT_TYPE, id: run.task_id },
    clear: { runID: run.run_id },
    payload: { text: '' },
  });

  const cleared = await readRun(tx, run.run_id);

  invariant(cleared !== null, 'the run was just read');

  return cleared;
}
