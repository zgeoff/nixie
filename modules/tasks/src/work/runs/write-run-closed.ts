import type { TurnFailure } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskRunRow, TasksScope } from '../../types.ts';
import { LIMIT_HOLD_REASON, TASK_KINDS } from '../constants.ts';
import type { TaskParts } from '../types.ts';

export interface RunEnding {
  readonly outcome: 'done' | 'failed';

  // Why it failed, or null.
  readonly failure: TurnFailure | null;

  // Whether nothing works on the run's thread again.
  readonly isThreadOver: boolean;
}

// Ends one run and its hold on its thread, and leaves the task as it is.
export async function writeRunClosed(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'work'>,
  run: TaskRunRow,
  end: RunEnding,
): Promise<void> {
  const subject = { type: RUN_SUBJECT_TYPE, id: run.run_id } as const;
  const failure = end.failure;

  await tx.append({
    kind: TASK_KINDS.runEnded,
    subject,
    clear: { outcome: end.outcome },
    ...(failure === null
      ? {}
      : {
          payload: { text: failure.text, lastError: failure.lastError ?? null },

          // The error can quote the task's words, so a forget of the task erases it too.
          references: [{ role: 'copies', target: { type: TASK_SUBJECT_TYPE, id: run.task_id } }],
        }),
  });

  await tx.withdrawQuestions(subject);

  if (run.limit_meter !== null) {
    await tx.release(subject, LIMIT_HOLD_REASON);
  }

  await parts.work.finish(tx.wired, run.thread_id, { leave: end.isThreadOver ? 'ended' : 'open' });
}
