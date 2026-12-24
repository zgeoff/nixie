import type { WriteTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import type { endedAs } from '../messages/task-message-types.ts';
import { readRun } from '../state/read-run.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';

// Closes each question that others asked a task which will not answer any more, and wakes who asked.
export async function writeAskedEnded(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
  taskID: string,
  state: z.infer<typeof endedAs>,
): Promise<void> {
  const asks = await tx.db
    .selectFrom('tasks_asks')
    .selectAll()
    .where('asked', '=', taskID)
    .orderBy('since_ms')
    .execute();

  for (const ask of asks) {
    const run = await readRun(tx, ask.run_id);
    const asked = await readTask(tx, taskID);

    const kept = await tx.append({
      kind: TASK_KINDS.askClosed,
      subject: { type: RUN_SUBJECT_TYPE, id: ask.run_id },
      clear: { asked: taskID, why: 'ended', isUnheard: false },
    });

    if (run?.state !== 'open' || asked === null) {
      continue;
    }

    // A forget would take a copy of the name with it, and the news.
    const isForgotten = state === 'forgotten';
    const name = isForgotten ? null : await readTaskName(tx, asked);

    await parts.messages.deliver(tx.wired, run.thread_id, 'askEnded', {
      key: `ask-ended/${kept.eventID}`,
      value: { name, state },
      copies: isForgotten ? [] : [{ type: TASK_SUBJECT_TYPE, id: taskID }],
      wake: true,
    });
  }
}
