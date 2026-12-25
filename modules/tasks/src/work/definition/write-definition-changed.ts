import type { WriteTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { parseDefinitionWords } from '../state/parse-definition-words.ts';
import type { DefinitionWords } from '../state/parse-definition-words.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { TaskItem } from '../types.ts';
import { collectChangedFields } from './collect-changed-fields.ts';

export interface DefinitionChange {
  readonly words: DefinitionWords;
  readonly definition: TaskDefinition;

  // What the task had when the user's rules last covered all of it, or null.
  readonly covered: TaskDefinition | null;
}

// Keeps all that the task has from then on, in one event, so an undo needs only the event before it. It
// writes nothing when nothing differs, and returns the task as it is then.
export async function writeDefinitionChanged(
  tx: WriteTx<TasksScope>,
  task: TaskItem,
  change: DefinitionChange,
): Promise<TaskItem> {
  const before = await readEventWords(tx, task.definition_event_id, parseDefinitionWords);

  const fields = [
    ...(before?.brief === change.words.brief ? [] : ['brief']),
    ...(isSameWhen(before?.when ?? null, change.words.when) ? [] : ['when']),
    ...collectChangedFields(task.definition, change.definition),
  ];

  if (fields.length === 0) {
    return task;
  }

  await tx.append({
    kind: TASK_KINDS.changed,
    subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
    clear: {
      fields,
      definition: { ...change.definition },
      covered: change.covered === null ? null : { ...change.covered },
    },
    copies: [],
    payload: { ...change.words },
  });

  const changed = await readTask(tx, task.task_id);

  invariant(changed !== null, 'a task that changed has its row');

  return changed;
}

function isSameWhen(before: DefinitionWords['when'], after: DefinitionWords['when']): boolean {
  return JSON.stringify(before) === JSON.stringify(after);
}
