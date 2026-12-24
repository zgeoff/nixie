import type { Actor, ReadTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';
import type { ViewReader } from './read-task-view.ts';

// What every view of one read shares.
export async function readViewReader(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  actor: Actor,
): Promise<ViewReader> {
  return {
    ownerName: parts.options.isOwner(actor) ? null : parts.options.ownerName,
    openActions: await tx.readOpenActionCounts(TASK_SUBJECT_TYPE),
  };
}
