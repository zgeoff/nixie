import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx, SubjectRef } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { taskIDInput } from '../../inputs/task-id-input.ts';
import type { TasksScope } from '../../types.ts';
import { findTaskID } from '../state/find-task-id.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { writeTaskStopped } from '../write-task-stopped.ts';
import { endedRefusal, notFoundRefusal } from './change-refusal.ts';
import { readNameFields } from './read-name-fields.ts';

const stopTaskOutput = z.object({ kind: z.literal('stopped') });

const stopTaskRefusal = z.discriminatedUnion('kind', [
  notFoundRefusal,
  endedRefusal,

  // A task stops only a task that it started.
  z.object({ kind: z.literal('not-started-by-you') }),
]);

type StopTaskRefusal = z.infer<typeof stopTaskRefusal>;

export function buildStopTask(
  parts: TaskParts,
): Operation<
  TasksScope,
  z.infer<typeof taskIDInput>,
  z.infer<typeof stopTaskOutput>,
  StopTaskRefusal
> {
  return {
    description:
      'Stops a task for good: it does no more work, sends no report, and nothing starts it again. Use it for a task that is no longer needed, whether it is working, waiting for its next time or resting. A stopped task keeps its record, and tasks_list still shows it with include set to all. It refuses a task that has already ended. A task can stop only the tasks that it started.',
    toolName: 'tasks_stop',
    input: taskIDInput,
    output: stopTaskOutput,
    refusal: stopTaskRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'not-found' }, () => 'There is no task with that ID.')
        .with({ kind: 'ended' }, () => 'The task has already ended.')
        .with(
          { kind: 'not-started-by-you' },
          () => 'A task can stop only a task that it started, so this one goes on.',
        )
        .exhaustive(),
    check: async (input, tx) => {
      const found = await readStoppable(tx, input.taskID, tx.action.cause);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      ...CHANGES_TASKS,
      uses: [{ type: TASK_SUBJECT_TYPE, id: input.taskID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Stop a task',
      fields: await readNameFields(tx, input.taskID),
    }),
    apply: async (tx, input) => {
      const found = await readStoppable(tx, input.taskID, tx.action.cause);

      if (found.kind === 'refused') {
        return found;
      }

      const stopperID = findTaskID(tx.action.cause);
      const isByStarter = stopperID !== undefined && stopperID === found.task.started_by;
      const toldAs = isByStarter ? null : 'stopped';

      await writeTaskStopped(tx, parts, found.task, toldAs);

      return done({ kind: 'stopped' } as const);
    },
  };
}

type Stoppable =
  | { readonly kind: 'found'; readonly task: TaskItem }
  | { readonly kind: 'refused'; readonly refusal: StopTaskRefusal };

async function readStoppable(
  tx: ReadTx<TasksScope>,
  taskID: string,
  cause: readonly SubjectRef[],
): Promise<Stoppable> {
  const task = await readTask(tx, taskID);

  const stopperID = findTaskID(cause);

  if (task === null) {
    return refuse({ kind: 'not-found' });
  }

  if (stopperID !== undefined && task.started_by !== stopperID) {
    return refuse({ kind: 'not-started-by-you' });
  }

  return task.state === 'open'
    ? { kind: 'found', task }
    : refuse({ kind: 'ended', state: task.state });
}
