import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE, TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TaskCard, TasksScope } from '../../types.ts';
import { CARD_HOLD_REASON, TASK_KINDS } from '../constants.ts';
import { writeRunRenewed } from '../runs/write-run-renewed.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import type { TaskItem, TaskParts } from '../types.ts';

// Keeps what became of the card for a task, and lets each run go that waited for it, with what the task
// has by then.
export async function writeCardSet(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  card: TaskCard,
): Promise<void> {
  if (card === task.card) {
    return;
  }

  const runs = await readOpenRuns(tx, task.task_id);

  await tx.append({
    kind: TASK_KINDS.cardSet,
    subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
    clear: { card },
  });

  if (card === 'waiting') {
    return;
  }

  for (const run of runs.filter((one) => one.is_card_held === 1)) {
    if (run.definition_event_id !== task.definition_event_id) {
      await writeRunRenewed(tx, parts, task, run);
    }

    await tx.release({ type: RUN_SUBJECT_TYPE, id: run.run_id }, CARD_HOLD_REASON);
  }
}
