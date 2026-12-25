import type { WriteTx } from '@heynixie/kernel';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { RunMeter, TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import type { BegunRun } from './write-run-begun.ts';
import { writeRunHeld } from './write-run-held.ts';

interface CheckedStart {
  readonly runID: string;
  readonly begun: BegunRun;
}

// Holds a run that begins with a dollar limit and no price to count with, or while the user's limits
// can't be read.
export async function writeStartChecked(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  start: CheckedStart,
): Promise<void> {
  const meter = await readStartMeter(tx, parts, task, start.begun);

  if (meter === null) {
    return;
  }

  await tx.append({
    kind: TASK_KINDS.limitReached,
    subject: { type: RUN_SUBJECT_TYPE, id: start.runID },
    clear: { meter },
  });

  await writeRunHeld(tx, parts, task, { runID: start.runID, failure: null });
}

async function readStartMeter(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  begun: BegunRun,
): Promise<Extract<RunMeter, 'limits-damaged' | 'no-price'> | null> {
  if (begun.isLimitsDamaged) {
    return 'limits-damaged';
  }

  if (begun.limits.dollars === null) {
    return null;
  }

  const isPriced = await parts.options.hasPrices(tx.wired, task.definition.model);

  return isPriced ? null : 'no-price';
}
