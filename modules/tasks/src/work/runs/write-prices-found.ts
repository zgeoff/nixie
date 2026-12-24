import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import { pickCappedLimits } from '../../limits/pick-capped-limits.ts';
import { readLimitSettings } from '../../settings/read-limit-settings.ts';
import type { TaskLimits, TaskRunRow, TasksScope } from '../../types.ts';
import { LIMIT_HOLD_REASON, TASK_KINDS } from '../constants.ts';
import { parseDefinition } from '../state/parse-definition.ts';
import { readRunModel } from '../state/read-run-model.ts';
import { readThreadTask } from '../state/read-thread-task.ts';
import type { TaskParts } from '../types.ts';
import { writeRunHeld } from './write-run-held.ts';

// Lets each run go on that waited for its model to have a price, or for limits that nixie can read.
export async function writePricesFound(tx: WriteTx<TasksScope>, parts: TaskParts): Promise<void> {
  const held = await tx.db
    .selectFrom('tasks_runs')
    .selectAll()
    .where('limit_meter', 'in', ['no-price', 'limits-damaged'])
    .where('state', '=', 'open')
    .execute();

  for (const run of held) {
    // The task as the run works by it, whatever was changed since it opened.
    const task = await readThreadTask(tx, run.thread_id);

    invariant(task !== null, 'a run goes with its task');

    const limits = await readLimitsNow(tx, run);

    if (limits === null) {
      continue;
    }

    const hasPrices = await readHasPrices(tx, parts, run.thread_id);

    const isPriced = limits.dollars === null || hasPrices;
    const subject = { type: RUN_SUBJECT_TYPE, id: run.run_id } as const;

    if (isPriced) {
      await tx.append({ kind: TASK_KINDS.limitsRaised, subject, clear: { limits: { ...limits } } });
      await tx.release(subject, LIMIT_HOLD_REASON);
    } else if (run.limit_meter === 'limits-damaged') {
      await tx.append({ kind: TASK_KINDS.limitsRaised, subject, clear: { limits: { ...limits } } });
      await tx.append({ kind: TASK_KINDS.limitReached, subject, clear: { meter: 'no-price' } });

      await writeRunHeld(tx, parts, task, { runID: run.run_id, failure: null });
    }
  }
}

// The limits a held run works under, which one that opened while they couldn't be read takes now, or
// null while they still can't.
async function readLimitsNow(tx: WriteTx<TasksScope>, run: TaskRunRow): Promise<TaskLimits | null> {
  if (run.limit_meter !== 'limits-damaged') {
    return { turns: run.limit_turns, dollars: run.limit_dollars };
  }

  const settings = await readLimitSettings(tx);

  return settings === null
    ? null
    : pickCappedLimits(parseDefinition(run.definition).limits, settings);
}

async function readHasPrices(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  threadID: string,
): Promise<boolean> {
  const model = await readRunModel(tx, parts, threadID);

  return parts.options.hasPrices(tx.wired, model);
}
