import type { WriteTx } from '@heynixie/kernel';
import type { TasksScope } from '../../types.ts';
import type { TaskParts } from '../types.ts';
import { readAsksOf } from './read-asks-of.ts';
import type { AskedEnding } from './types.ts';
import { writeAsksEnded } from './write-asks-ended.ts';

// Closes each question that others asked a task which will not answer any more, and tells who asked.
export async function writeAskedEnded(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages'>,
  taskID: string,
  ending: AskedEnding,
): Promise<void> {
  const asks = await readAsksOf(tx, taskID);

  await writeAsksEnded(tx, parts, asks, ending);
}
