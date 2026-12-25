import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskAskRow, TaskRunRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { writeMessageUnwoken } from '../messages/write-message-unwoken.ts';
import { writeTaskWoken } from '../messages/write-task-woken.ts';
import { readRun } from '../state/read-run.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { writeAsksAnswered } from './write-asks-answered.ts';

export interface Reply {
  readonly key: string;
  readonly value: { readonly name: string; readonly text: string };
  readonly from: TaskRunRow;
}

// Sends the last words of a run to a task that asked it, and closes the question.
export async function writeAskReplied(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
  ask: TaskAskRow,
  reply: Reply,
): Promise<void> {
  const isWoken = await writeReply(tx, parts, ask, reply);

  await writeAsksAnswered(tx, [ask], { why: 'answered', isUnheard: !isWoken });
}

// Returns whether the asker woke for the reply, which it doesn't past the limit on wakes. A task that
// started the asker then waits for it no more.
async function writeReply(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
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

    if (asker.started_by === reply.from.task_id) {
      await tx.append({
        kind: TASK_KINDS.starterFreed,
        subject: { type: RUN_SUBJECT_TYPE, id: run.run_id },
        clear: {},
      });
    }

    return false;
  }

  await writeTaskWoken(tx, asker);

  return true;
}
