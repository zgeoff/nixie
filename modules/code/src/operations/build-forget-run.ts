import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { ERASES_RUN, RUN_SUBJECT_TYPE } from '../constants.ts';
import { forgetRunInput } from '../inputs/forget-run-input.ts';
import type { CodeScope } from '../types.ts';
import { notFound } from './code-refused.ts';

const forgetRunOutput = z.object({
  kind: z.literal('forgotten'),

  erasedEvents: z.int(),
});

export function buildForgetRun(): Operation<
  CodeScope,
  z.infer<typeof forgetRunInput>,
  z.infer<typeof forgetRunOutput>,
  z.infer<typeof notFound>
> {
  return {
    description:
      'Forgets the run and its private output files. The action result keeps the output it shows. Files the program wrote and messages that sent them stay.',
    input: forgetRunInput,
    output: forgetRunOutput,
    refusal: notFound,
    impact: () => ERASES_RUN,
    describe: (input) => ({
      sentence: 'Forget a code run',
      fields: [{ label: 'Run', value: input.run }],
    }),
    apply: async (tx, input) => {
      const run = await tx.db
        .selectFrom('code_runs')
        .select('run_id')
        .where('run_id', '=', input.run)
        .executeTakeFirst();

      if (run === undefined) {
        return refuse({ kind: 'not-found' } as const);
      }

      const isForgotten = await tx.readIsErased({ type: RUN_SUBJECT_TYPE, id: input.run });

      if (isForgotten) {
        return refuse({ kind: 'not-found' } as const);
      }

      const erased = await tx.forget({ type: RUN_SUBJECT_TYPE, id: input.run });

      return done({
        kind: 'forgotten',
        erasedEvents: erased.erasedEvents,
      } as const);
    },
  };
}
