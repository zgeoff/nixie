import type { WriteTx } from '@heynixie/kernel';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TaskAskRow, TaskRunRow, TasksScope } from '../../types.ts';
import { readAsksByHearing } from '../asks/read-asks-by-hearing.ts';
import { writeAskReplied } from '../asks/write-ask-replied.ts';
import { writeAsksEnded } from '../asks/write-asks-ended.ts';
import { parseRepliedPayload } from '../state/parse-replied-payload.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';

// Answers each task that this one started, asked it and got no message back, with the last words of the
// turn that read the question. The run waits for that task and the task for the answer, so neither
// would go on. A turn that said nothing tells it so.
export async function writeStartedAnswered(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  run: TaskRunRow,
): Promise<void> {
  const asks = await readAsksByHearing(tx, parts, run);

  const started: TaskAskRow[] = [];

  for (const ask of asks.heard) {
    const asker = await readTask(tx, ask.task_id);

    if (asker?.started_by === task.task_id) {
      started.push(ask);
    }
  }

  const replyID = run.reply_event_id;
  const words = replyID === null ? null : await readEventWords(tx, replyID, parseRepliedPayload);

  for (const ask of started) {
    // Words from before the question answer something else.
    if (replyID === null || words === null || (run.reply_seq ?? 0) < ask.asked_seq) {
      await writeAsksEnded(tx, parts, [ask], 'finished');
    } else {
      await writeAskReplied(tx, parts, ask, {
        key: `answer/${replyID}`,
        value: { name: await readTaskName(tx, task), text: words.text },
        from: run,
      });
    }
  }
}
