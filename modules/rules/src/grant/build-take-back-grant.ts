import type { Operation } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import type { z } from 'zod';
import { missingSchema } from '../schema/constants.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { takeBackGrantInputSchema, takeBackGrantOutputSchema } from './constants.ts';
import type { Grants } from './create-grants.ts';

// Undoes one approved card, and nothing that another card wrote. It only narrows what may run.
export function buildTakeBackGrant(
  deps: Pick<Grants, 'writeTakenBack'>,
): Operation<
  RulesScope,
  z.output<typeof takeBackGrantInputSchema>,
  z.output<typeof takeBackGrantOutputSchema>,
  z.output<typeof missingSchema>
> {
  return {
    description:
      'Takes back the rules that one approved card wrote, and returns the rules it changed. A rule that was changed since, so that taking it back is not safe, stays, and is returned as left.',
    input: takeBackGrantInputSchema,
    output: takeBackGrantOutputSchema,
    refusal: missingSchema,
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Take back the rules that an approval wrote', fields: [] }),
    apply: async (tx, input) => {
      const undone = await deps.writeTakenBack(tx, { actionID: input.grantActionID });

      return undone === null ? refuse({ code: 'missing' as const }) : done(undone);
    },
  };
}
