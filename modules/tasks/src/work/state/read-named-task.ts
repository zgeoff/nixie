import type { ReadTx } from '@heynixie/kernel';
import { pickEventWords } from '../../state/pick-event-words.ts';
import type { TasksScope } from '../../types.ts';
import type { WholeTask } from '../types.ts';
import { parseDefinitionWords } from './parse-definition-words.ts';
import type { DefinitionWords } from './parse-definition-words.ts';
import { readWholeTask } from './read-whole-task.ts';
import { toTaskItem } from './to-task-item.ts';

export interface NamedTask {
  readonly task: WholeTask;
  readonly words: DefinitionWords;
}

// The task that has not ended and has exactly this name, or null.
export async function readNamedTask(
  tx: ReadTx<TasksScope>,
  name: string,
): Promise<NamedTask | null> {
  const open = await tx.db
    .selectFrom('tasks_tasks')
    .selectAll()
    .where('state', '=', 'open')
    .orderBy('created_at_ms')
    .execute();

  const payloads = await tx.readPayloads(open.map((task) => task.definition_event_id));

  for (const row of open) {
    const words = pickEventWords(payloads.get(row.definition_event_id), parseDefinitionWords);

    if (words?.name === name) {
      return { task: await readWholeTask(tx, toTaskItem(row)), words };
    }
  }

  return null;
}
