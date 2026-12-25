import type { Actor, ReadTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';
import { pickOwnCounts } from './pick-own-counts.ts';
import type { ViewReader } from './read-task-view.ts';

// What every view of one read shares.
export async function readViewReader(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  actor: Actor,
): Promise<ViewReader> {
  const started = await tx.db
    .selectFrom('tasks_tasks')
    .select(['task_id', 'started_by'])
    .where('started_by', 'is not', null)
    .execute();

  const counts = await tx.readOpenActionCounts(TASK_SUBJECT_TYPE);

  return {
    ownerName: parts.options.isOwner(actor) ? null : parts.options.ownerName,
    openActions: pickOwnCounts(counts, started),
  };
}
