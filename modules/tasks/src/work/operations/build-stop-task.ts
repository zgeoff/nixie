import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { taskIDInput } from '../../inputs/task-id-input.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { writeTaskStopped } from '../write-task-stopped.ts';
import { readNameFields } from './read-name-fields.ts';

const stopTaskOutput = z.object({ kind: z.literal('stopped') });

const stopTaskRefusal = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('not-found') }),
  z.object({
    kind: z.literal('ended'),
    state: z.enum(['done', 'failed', 'stopped', 'ended', 'skipped']),
  }),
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
      'Stops a task for good: it does no more work, sends no report, and nothing starts it again. Use it for a task that is no longer needed, whether it is working, waiting for its next time or resting. A stopped task keeps its record, and tasks_list still shows it with include set to all. It refuses a task that has already ended.',
    toolName: 'tasks_stop',
    input: taskIDInput,
    output: stopTaskOutput,
    refusal: stopTaskRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'not-found' }, () => 'There is no task with that ID.')
        .with({ kind: 'ended' }, () => 'The task has already ended.')
        .exhaustive(),
    check: async (input, tx) => {
      const found = await readStoppable(tx, input.taskID);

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
      const found = await readStoppable(tx, input.taskID);

      if (found.kind === 'refused') {
        return found;
      }

      await writeTaskStopped(tx, parts, found.task);

      return done({ kind: 'stopped' } as const);
    },
  };
}

type Stoppable =
  | { readonly kind: 'found'; readonly task: TaskItemRow }
  | { readonly kind: 'refused'; readonly refusal: StopTaskRefusal };

async function readStoppable(tx: ReadTx<TasksScope>, taskID: string): Promise<Stoppable> {
  const task = await readTask(tx, taskID);

  if (task === null) {
    return refuse({ kind: 'not-found' });
  }

  return task.state === 'open'
    ? { kind: 'found', task }
    : refuse({ kind: 'ended', state: task.state });
}
