import type { WriteTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { readDefinedGrant } from './read-defined-grant.ts';

// Closes a card that waits for the task, and leaves the rules of an earlier yes. A task that would do
// nothing needs no card, so an offer for one only takes back what waits.
export async function writeCardClosed(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  task: TaskItem,
): Promise<void> {
  const grant = await readDefinedGrant(tx, parts, task, {
    definition: task.definition,
    agreed: null,
  });

  await parts.options.rules?.offer(tx.wired, { ...grant, operations: [], startsLater: false });
}
