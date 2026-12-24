import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TaskAskRow, TaskRunRow, TasksScope } from '../../types.ts';
import { writeMessageUnwoken } from '../messages/write-message-unwoken.ts';
import { writeTaskWoken } from '../messages/write-task-woken.ts';
import { parseRepliedPayload } from '../state/parse-replied-payload.ts';
import { readRun } from '../state/read-run.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { readAsksByHearing } from './read-asks-by-hearing.ts';
import { writeAsksAnswered } from './write-asks-answered.ts';

// Sends the last words of a run that is done to each task whose question it read and left open. A run
// with no words leaves them open.
export async function writeAsksReplied(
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

  const value = { name: await readTaskName(tx, task), text: words.text };

  const asks = await readAsksByHearing(tx, parts, run);

  for (const ask of asks.heard) {
    const isWoken = await writeReply(tx, parts, ask, {
      key: `answer/${replyID}`,
      value,
      from: run,
    });

    await writeAsksAnswered(tx, [ask], { why: 'answered', isUnheard: !isWoken });
  }
}

interface Reply {
  readonly key: string;
  readonly value: { readonly name: string; readonly text: string };
  readonly from: TaskRunRow;
}

// Returns whether the asker woke for the reply, which it doesn't past the limit on wakes.
async function writeReply(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  ask: TaskAskRow,
  reply: Reply,
): Promise<boolean> {
  const run = await readRun(tx, ask.run_id);
  const asker = await readTask(tx, ask.task_id);

  if (run?.state !== 'open' || asker === null) {
    return false;
  }

  const delivered = await parts.messages.deliver(tx.wired, run.thread_id, 'told', {
    key: reply.key,
    value: reply.value,
    copies: [reply.from.task_id, asker.task_id].map((id) => ({ type: TASK_SUBJECT_TYPE, id })),
    wake: true,
    from: { thread: reply.from.thread_id },
  });

  if (delivered.kind !== 'accepted') {
    return false;
  }

  if (!delivered.wakes) {
    await writeMessageUnwoken(tx, asker, delivered.messageID);

    return false;
  }

  await writeTaskWoken(tx, asker);

  return true;
}
