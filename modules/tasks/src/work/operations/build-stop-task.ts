import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx, SubjectRef } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { taskIDInput } from '../../inputs/task-id-input.ts';
import type { TasksScope } from '../../types.ts';
import { findTaskID } from '../state/find-task-id.ts';
import { readOpenRuns } from '../state/read-open-runs.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import { probeWorking } from '../view/probe-working.ts';
import { writeTaskStopped } from '../write-task-stopped.ts';
import { endedRefusal, notFoundRefusal } from './change-refusal.ts';
import { pickStopIssue } from './pick-stop-issue.ts';
import { readNameFields } from './read-name-fields.ts';

const stopTaskOutput = z.object({ kind: z.literal('stopped') });

const stopTaskRefusal = z.discriminatedUnion('kind', [
  notFoundRefusal,
  endedRefusal,

  // What a task may not stop: itself, one that a trigger starts, and one that works now.
  z.object({ kind: z.literal('own-task') }),
  z.object({ kind: z.literal('has-when') }),
  z.object({ kind: z.literal('still-working') }),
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
      'Stops a task and cancels its future starts. A run in progress ends as stopped. {{ owner.name }} can undo your stop of a scheduled task from its notice. Use it for a task that is no longer needed, whether it is working, waiting for its next time or resting. A stopped task keeps its record, and tasks_list still shows it with include set to all. It refuses a task that has already ended. A task can stop any other task that rests and has no when.',
    toolName: 'tasks_stop',
    input: taskIDInput,
    output: stopTaskOutput,
    refusal: stopTaskRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'not-found' }, () => 'There is no task with that ID.')
        .with({ kind: 'ended' }, () => 'The task has already ended.')
        .with(
          { kind: 'own-task' },
          () =>
            'A task never stops itself with this tool. End your turn, or use tasks_end in an ongoing task.',
        )
        .with(
          { kind: 'has-when' },
          () => 'A trigger starts this task, so only the conversation can stop it.',
        )
        .with(
          { kind: 'still-working' },
          () => 'This task still works, and a task can stop only one that rests.',
        )
        .exhaustive(),
    check: async (input, tx) => {
      const found = await readStoppable(tx, parts, input.taskID, tx.action.cause);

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
      const found = await readStoppable(tx, parts, input.taskID, tx.action.cause);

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
  parts: Pick<TaskParts, 'work'>,
  taskID: string,
  cause: readonly SubjectRef[],
): Promise<Stoppable> {
  const task = await readTask(tx, taskID);

  if (task === null) {
    return refuse({ kind: 'not-found' });
  }

  if (task.state !== 'open') {
    return refuse({ kind: 'ended', state: task.state });
  }

  const [run] = await readOpenRuns(tx, taskID);

  const issue = pickStopIssue(findTaskID(cause) ?? null, {
    taskID,
    startsOn: task.definition.startsOn,
    isWorking: await probeWorking(tx, parts, run ?? null),
  });

  return issue === null ? { kind: 'found', task } : refuse({ kind: issue });
}
