import type { Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import { missingSchema } from '../schema/constants.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { takeBackTaskInputSchema, takeBackTaskOutputSchema } from './constants.ts';
import type { TaskGrants } from './create-task-grants.ts';

// Undoes one approved card of a task's rules, and nothing that another card wrote. It only narrows
// what may run.
export function buildTakeBackTask(
  deps: Pick<TaskGrants, 'writeTakenBack'>,
): Operation<
  RulesScope,
  z.output<typeof takeBackTaskInputSchema>,
  z.output<typeof takeBackTaskOutputSchema>,
  z.output<typeof missingSchema>
> {
  return {
    description:
      'Takes back the rules that one approved card gave a task, and returns the rules it changed. A rule that was changed since, so that taking it back is not safe, stays, and is returned as left.',
    input: takeBackTaskInputSchema,
    output: takeBackTaskOutputSchema,
    refusal: missingSchema,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Take back the rules that an approval gave a task', fields: [] }),
    apply: async (tx, input) => {
      const undone = await deps.writeTakenBack(tx, { actionID: input.grantActionID });

      return undone === null ? refuse({ code: 'missing' as const }) : done(undone);
    },
  };
}
