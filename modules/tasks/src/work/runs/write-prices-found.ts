import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { LIMIT_HOLD_REASON, TASK_KINDS } from '../constants.ts';
import type { CreateTasksOptions } from '../types.ts';

// Lets each run go on that waited for a price, once the model has one.
export async function writePricesFound(
  tx: WriteTx<TasksScope>,
  hasPrices: CreateTasksOptions['hasPrices'],
): Promise<void> {
  const held = await tx.db
    .selectFrom('tasks_runs')
    .select('run_id')
    .where('limit_meter', '=', 'no-price')
    .where('state', '=', 'open')
    .execute();

  if (held.length === 0 || !(await hasPrices(tx.wired))) {
    return;
  }

  for (const run of held) {
    const subject = { type: RUN_SUBJECT_TYPE, id: run.run_id } as const;

    await tx.append({ kind: TASK_KINDS.limitsRaised, subject, clear: { limits: null } });
    await tx.release(subject, LIMIT_HOLD_REASON);
  }
}
