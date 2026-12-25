import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskAskRow, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';

interface AskClosing {
  readonly why: 'answered' | 'user-wrote' | 'ended';

  // Whether what closed it came past the limit on wakes, so the task sleeps on.
  readonly isUnheard: boolean;
}

// Closes questions whose asker was told already, by what closes them.
export async function writeAsksClosed(
  tx: WriteTx<TasksScope>,
  asks: readonly TaskAskRow[],
  closing: AskClosing,
): Promise<void> {
  for (const ask of asks) {
    await tx.append({
      kind: TASK_KINDS.askClosed,
      subject: { type: RUN_SUBJECT_TYPE, id: ask.run_id },
      clear: { asked: ask.asked, why: closing.why, isUnheard: closing.isUnheard },
    });
  }
}
