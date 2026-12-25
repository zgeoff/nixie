import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { taskIDInput } from '../../inputs/task-id-input.ts';
import type { TasksScope } from '../../types.ts';
import { readOpenGrant } from '../grant/read-task-grant.ts';
import { offeredRules, toOfferedRules } from '../grant/to-offered-rules.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { endedRefusal, notFoundRefusal } from './change-refusal.ts';
import { readNameFields } from './read-name-fields.ts';

const askedAgain = z.object({ kind: z.literal('asked-again'), rules: offeredRules.nullable() });

const askAgainRefusal = z.discriminatedUnion('kind', [
  notFoundRefusal,
  endedRefusal,

  // The user said no to no card of it, so there is none to open again.
  z.object({ kind: z.literal('not-declined') }),
]);

// Opens the card for a task again after the user said no to it. The task goes on meanwhile, and asks
// about each action as before.
export function buildAskAgain(
  parts: Pick<TaskParts, 'options'>,
): Operation<
  TasksScope,
  z.infer<typeof taskIDInput>,
  z.infer<typeof askedAgain>,
  z.infer<typeof askAgainRefusal>
> {
  return {
    description: 'Opens the card for what a task may do without asking again, after a no to it.',
    input: taskIDInput,
    output: askedAgain,
    refusal: askAgainRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'not-found' }, () => 'There is no task with that ID.')
        .with({ kind: 'ended' }, () => 'The task has already ended.')
        .with({ kind: 'not-declined' }, () => 'The task has no card that was declined.')
        .exhaustive(),
    impact: (input) => ({
      ...CHANGES_TASKS,
      uses: [{ type: TASK_SUBJECT_TYPE, id: input.taskID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Open the card for a task again',
      fields: await readNameFields(tx, input.taskID),
    }),
    apply: async (tx, input) => {
      const task = await readTask(tx, input.taskID);

      if (task === null) {
        return refuse({ kind: 'not-found' } as const);
      }

      if (task.state !== 'open') {
        return refuse({ kind: 'ended', state: task.state } as const);
      }

      if (task.card !== 'no') {
        return refuse({ kind: 'not-declined' } as const);
      }

      const grant = await readOpenGrant(tx, parts, task);
      const proposal = await parts.options.rules?.offer(tx.wired, grant);

      return done({ kind: 'asked-again', rules: toOfferedRules(proposal ?? null) } as const);
    },
  };
}
