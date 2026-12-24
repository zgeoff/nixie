import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskAskRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';

interface Answer {
  readonly why: 'answered' | 'user-wrote';

  // Whether the answer came past the limit on wakes, so the task sleeps on.
  readonly isUnheard: boolean;
}

export async function writeAsksAnswered(
  tx: WriteTx<TasksScope>,
  asks: readonly TaskAskRow[],
  answer: Answer,
): Promise<void> {
  for (const ask of asks) {
    await tx.append({
      kind: TASK_KINDS.askClosed,
      subject: { type: RUN_SUBJECT_TYPE, id: ask.run_id },
      clear: { asked: ask.asked, why: answer.why, isUnheard: answer.isUnheard },
    });
  }
}
