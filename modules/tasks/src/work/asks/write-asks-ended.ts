import type { WriteTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskAskRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import type { endedAs } from '../messages/task-message-types.ts';
import { readRun } from '../state/read-run.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';

// Closes questions that no answer will come to, and wakes who asked.
export async function writeAsksEnded(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
  asks: readonly TaskAskRow[],
  state: z.infer<typeof endedAs>,
): Promise<void> {
  for (const ask of asks) {
    const run = await readRun(tx, ask.run_id);
    const asked = await readTask(tx, ask.asked);

    const kept = await tx.append({
      kind: TASK_KINDS.askClosed,
      subject: { type: RUN_SUBJECT_TYPE, id: ask.run_id },
      clear: { asked: ask.asked, why: 'ended', isUnheard: false },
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
      copies: isForgotten ? [] : [{ type: TASK_SUBJECT_TYPE, id: ask.asked }],
      wake: true,
    });
  }
}
