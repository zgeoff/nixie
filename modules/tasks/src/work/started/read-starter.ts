import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { RUN_SUBJECT_TYPE } from '../../constants.ts';
import type { TasksScope } from '../../types.ts';
import { findTaskID } from '../state/find-task-id.ts';
import { parseDefinition } from '../state/parse-definition.ts';
import { readRun } from '../state/read-run.ts';
import { readTask } from '../state/read-task.ts';
import { readWholeTask } from '../state/read-whole-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { collectUncoveredPlaces } from './collect-uncovered-places.ts';
import { pickHeldByBoth } from './pick-held-by-both.ts';
import type { Holdings } from './pick-held-by-both.ts';

export interface Starter {
  readonly task: TaskItem;
  readonly holds: Holdings;
}

// The task that an action works for, which its cause names first, with what it may give another. null
// for you and for the conversation, which start tasks with no task between.
export async function readStarter(
  tx: ReadTx<TasksScope>,
  parts: Pick<TaskParts, 'options'>,
  cause: ActionOrigin['cause'],
): Promise<Starter | null> {
  const taskID = findTaskID(cause);

  if (taskID === undefined) {
    return null;
  }

  const task = await readTask(tx, taskID);

  const runID = cause.find((subject) => subject.type === RUN_SUBJECT_TYPE)?.id;
  const run = runID === undefined ? null : await readRun(tx, runID);

  invariant(task !== null, 'a task that acts has not been forgotten');

  const now = await readWholeTask(tx, task);

  const began =
    run === null
      ? now
      : await readWholeTask(tx, {
          ...task,
          definition_event_id: run.definition_event_id,
          definition: parseDefinition(run.definition),
        });

  return {
    task,
    holds: pickHeldByBoth(began.definition, now.definition, (asked, had) =>
      collectUncoveredPlaces(parts, asked, had),
    ),
  };
}
