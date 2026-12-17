import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { ERASES_RUN, RUN_SUBJECT_TYPE } from '../constants.ts';
import { forgetRunInput } from '../inputs/forget-run-input.ts';
import type { CodeScope } from '../types.ts';
import { notFound } from './code-refused.ts';

const forgetRunOutput = z.object({
  kind: z.literal('forgotten'),

  // what the forget erased: the run's files, the sends of them, and every event and action
  // result that held them
  files: z.int(),
  sends: z.int(),
  erasedEvents: z.int(),
  erasedResults: z.int(),
});

// Erases a run's output, its files and every send of them, with the conversation's references.
export function buildForgetRun(): Operation<
  CodeScope,
  z.infer<typeof forgetRunInput>,
  z.infer<typeof forgetRunOutput>,
  z.infer<typeof notFound>
> {
  return {
    description:
      'Forgets a code run: erases what it printed, every file it wrote and each send of them. Nothing can bring it back.',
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

      const files = await tx.db
        .selectFrom('code_files')
        .select('file_id')
        .where('run_id', '=', input.run)
        .execute();

      const fileIDs = files.map((row) => row.file_id);

      const sends =
        fileIDs.length === 0
          ? []
          : await tx.db
              .selectFrom('code_sends')
              .select('event_id')
              .where('file_id', 'in', fileIDs)
              .execute();

      const erased = await tx.forget({ type: RUN_SUBJECT_TYPE, id: input.run });

      return done({
        kind: 'forgotten',
        files: fileIDs.length,
        sends: sends.length,
        erasedEvents: erased.erasedEvents,
        erasedResults: erased.erasedResults,
      } as const);
    },
  };
}
