import type { ReplyItem } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../constants.ts';
import { readTaskRow } from '../state/read-task-row.ts';
import type { TasksScope } from '../types.ts';
import type { TurnRun } from './types.ts';

// A reply to a run that ended while its turn ran stays out of the task's record, and so does a reply
// with no text, so a task that answers with nothing ends in silence.
export async function writeReply(
  tx: WriteTx<TasksScope>,
  run: TurnRun,
  item: ReplyItem,
): Promise<void> {
  const row = await readTaskRow(tx, run.taskID);

  const isLive = row?.state === 'running' || row?.state === 'limited';

  if (row === null || !isLive || row.run_event_id !== run.runEventID || item.text.trim() === '') {
    return;
  }

  await tx.append({
    kind: 'tasks.replied',
    subject: { type: TASK_SUBJECT_TYPE, id: run.taskID },
    clear: { key: item.key, final: item.final },
    payload: { text: item.text },
  });
}
