import type { ReadTx } from '@heynixie/kernel';
import { readEventWords } from '../../state/read-event-words.ts';
import type { TasksScope } from '../../types.ts';
import type { TaskItem, WholeTask } from '../types.ts';
import { parseSealedPlaces } from './parse-sealed-places.ts';

// The task with its places, which only its last definition event holds. Once nothing can read that event,
// the task has none, so it may send nowhere without asking.
export async function readWholeTask(tx: ReadTx<TasksScope>, task: TaskItem): Promise<WholeTask> {
  const sealed = await readEventWords(tx, task.definition_event_id, parseSealedPlaces);

  return {
    ...task,
    definition: { ...task.definition, places: sealed?.places ?? [] },
    covered:
      task.covered === null ? null : { ...task.covered, places: sealed?.coveredPlaces ?? [] },
  };
}
