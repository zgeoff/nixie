import type { WriteTx } from '@heynixie/kernel';
import type { z } from 'zod';
import type { TasksScope } from '../../types.ts';
import type { endedAs } from '../messages/task-message-types.ts';
import type { TaskParts } from '../types.ts';
import { readAsksOf } from './read-asks-of.ts';
import { writeAsksEnded } from './write-asks-ended.ts';

// Closes each question that others asked a task which will not answer any more, and wakes who asked.
export async function writeAskedEnded(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
  taskID: string,
  state: z.infer<typeof endedAs>,
): Promise<void> {
  const asks = await readAsksOf(tx, taskID);

  await writeAsksEnded(tx, parts, asks, state);
}
