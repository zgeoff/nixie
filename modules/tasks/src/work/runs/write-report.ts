import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { parseRepliedPayload } from '../state/parse-replied-payload.ts';
import { readTaskName } from '../state/read-task-name.ts';
import type { TaskItem, TaskParts } from '../types.ts';

// Makes the run's last reply the task's report, and sends it as the task's setting says. A run that ends
// with nothing to say has none. One that goes on past its limit reports again, so each report goes by
// what it says.
export async function writeReport(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  run: TaskRunRow,
): Promise<void> {
  const replyID = run.reply_event_id;
  const words = replyID === null ? null : await readEventWords(tx, replyID, parseRepliedPayload);

  if (replyID === null || words === null) {
    return;
  }

  await tx.append({
    kind: TASK_KINDS.reported,
    subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
    clear: { replyID },
  });

  if (task.definition.report === 'none') {
    return;
  }

  await parts.messages.deliver(tx.wired, parts.options.threadID, 'report', {
    key: `report/${replyID}`,
    value: { name: await readTaskName(tx, task), text: words.text },
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: task.definition.report === 'wake',
    from: { thread: run.thread_id },
  });
}
