import type { ReadTx } from '@heynixie/kernel';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TasksScope } from '../../types.ts';
import { parseDefinitionWords } from '../state/parse-definition-words.ts';
import type { TaskItem } from '../types.ts';

// The ID of the task that wrote this brief as it started the task, or null for a brief of the user or
// the conversation, who may have changed it since.
export async function readBriefStarter(
  tx: ReadTx<TasksScope>,
  task: Pick<TaskItem, 'task_id' | 'started_by'>,
  brief: string,
): Promise<string | null> {
  if (task.started_by === null) {
    return null;
  }

  const made = await tx.db
    .selectFrom('tasks_changes')
    .select('definition_event_id')
    .where('task_id', '=', task.task_id)
    .where('kind', '=', 'scheduled')
    .executeTakeFirstOrThrow();

  const words = await readEventWords(tx, made.definition_event_id, parseDefinitionWords);

  return words?.brief === brief ? task.started_by : null;
}
