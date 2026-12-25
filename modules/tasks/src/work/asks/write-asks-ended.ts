import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskAskRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import type { EndedAs } from '../messages/ended-as.ts';
import { readRun } from '../state/read-run.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { isToldByReport } from './is-told-by-report.ts';

// Closes questions that no answer will come to, and wakes who asked.
export async function writeAsksEnded(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
  asks: readonly TaskAskRow[],
  state: EndedAs,
): Promise<void> {
  for (const ask of asks) {
    const run = await readRun(tx, ask.run_id);
    const asked = await readTask(tx, ask.asked);

    const kept = await tx.append({
      kind: TASK_KINDS.askClosed,
      subject: { type: RUN_SUBJECT_TYPE, id: ask.run_id },
      clear: { asked: ask.asked, why: 'ended', isUnheard: false },
    });

    if (run?.state !== 'open' || asked === null || isToldByReport(asked, ask)) {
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
