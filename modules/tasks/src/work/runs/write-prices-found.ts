import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import { pickCappedLimits } from '../../limits/pick-capped-limits.ts';
import { readLimitSettings } from '../../settings/read-limit-settings.ts';
import type { TaskLimits, TaskRunRow, TasksScope } from '../../types.ts';
import { LIMIT_HOLD_REASON, TASK_KINDS } from '../constants.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';

// Lets each run go on that waited for its model to have a price, or for limits that nixie can read.
export async function writePricesFound(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
): Promise<void> {
  const held = await tx.db
    .selectFrom('tasks_runs')
    .selectAll()
    .where('limit_meter', 'in', ['no-price', 'limits-damaged'])
    .where('state', '=', 'open')
    .execute();

  for (const run of held) {
    const task = await readTask(tx, run.task_id);

    invariant(task !== null, 'a run goes with its task');

    const limits = await readLimitsNow(tx, run, task);

    if (limits === null) {
      continue;
    }

    const hasPrices = await parts.options.hasPrices(tx.wired, task.definition.model);

    const isPriced = limits.dollars === null || hasPrices;
    const subject = { type: RUN_SUBJECT_TYPE, id: run.run_id } as const;

    if (isPriced) {
      await tx.append({ kind: TASK_KINDS.limitsRaised, subject, clear: { limits: { ...limits } } });
      await tx.release(subject, LIMIT_HOLD_REASON);
    } else if (run.limit_meter === 'limits-damaged') {
      await tx.append({ kind: TASK_KINDS.limitsRaised, subject, clear: { limits: { ...limits } } });
      await tx.append({ kind: TASK_KINDS.limitReached, subject, clear: { meter: 'no-price' } });
    }
  }
}

// The limits a held run works under, which one that opened while they couldn't be read takes now, or
// null while they still can't.
async function readLimitsNow(
  tx: WriteTx<TasksScope>,
  run: TaskRunRow,
  task: TaskItem,
): Promise<TaskLimits | null> {
  if (run.limit_meter !== 'limits-damaged') {
    return { turns: run.limit_turns, dollars: run.limit_dollars };
  }

  const settings = await readLimitSettings(tx);

  return settings === null ? null : pickCappedLimits(task.definition.limits, settings);
}
