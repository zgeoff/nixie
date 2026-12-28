import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { writeStarterTold } from '../started/write-starter-told.ts';
import { parseRepliedPayload } from '../state/parse-replied-payload.ts';
import { readTaskName } from '../state/read-task-name.ts';
import type { TaskItem, TaskParts } from '../types.ts';

// Makes the run's last reply the task's report, for the task that started it or else the conversation,
// as the task's setting says. Gives false for a run that ends with nothing to say.
export async function writeReport(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  run: TaskRunRow,
): Promise<boolean> {
  const replyID = run.reply_event_id;
  const words = replyID === null ? null : await readEventWords(tx, replyID, parseRepliedPayload);

  // An empty one stands where a silent end set the run's earlier words aside.
  if (replyID === null || words === null || words.text === '') {
    return false;
  }

  await tx.append({
    kind: TASK_KINDS.reported,
    subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
    clear: { replyID },
  });

  const isKept = task.definition.report === 'none';
  const isWaking = task.definition.report === 'wake';

  const name = await readTaskName(tx, task);

  if (task.started_by !== null) {
    await writeStarterTold(tx, parts, task, {
      key: `report/${replyID}`,
      news: isKept
        ? { kind: 'ended', name, state: 'reported', reason: null }
        : { kind: 'report', name, text: words.text },
      run,
      wake: isWaking,
    });

    return true;
  }

  if (isKept) {
    return true;
  }

  await parts.messages.deliver(tx.wired, parts.options.threadID, 'report', {
    key: `report/${replyID}`,
    value: { name, text: words.text, taskID: toSubjectID(task.task_id, TASK_SUBJECT_TYPE) },

    wake: isWaking,
    from: { thread: run.thread_id },
  });

  return true;
}
