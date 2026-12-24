import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { ERASES_RUN, RUN_SUBJECT_TYPE } from '../constants.ts';
import { forgetRunInput } from '../inputs/forget-run-input.ts';
import type { CodeScope } from '../types.ts';
import { notFound } from './code-refused.ts';

const forgetRunOutput = z.object({
  kind: z.literal('forgotten'),

  // what the forget erased: the run's files, and every event and action result that held them
  files: z.int(),
  erasedEvents: z.int(),
  erasedResults: z.int(),

  // a damaged record hid what it links to, so a message that quotes the run may stay
  mayLeaveQuotes: z.literal(true).exactOptional(),
});

// Erases a run's output, its files and every message that sent one.
export function buildForgetRun(): Operation<
  CodeScope,
  z.infer<typeof forgetRunInput>,
  z.infer<typeof forgetRunOutput>,
  z.infer<typeof notFound>
> {
  return {
    description:
      'Forgets a code run: erases what it printed, every file it wrote and each message that sent one. Nothing can bring it back.',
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

      const outputs = await tx.db
        .selectFrom('code_outputs')
        .select('file_id')
        .where('run_id', '=', input.run)
        .execute();

      // A file can be forgotten on its own, which leaves the run's row of it in place.
      const kept = [];

      for (const output of outputs) {
        if (!(await tx.readIsErased({ type: FILE_SUBJECT_TYPE, id: output.file_id }))) {
          kept.push(output.file_id);
        }
      }

      // A forget of a file the run read takes its output alone, so the files it wrote can still go.
      const hasOutput = !(await tx.readIsErased({ type: RUN_SUBJECT_TYPE, id: input.run }));

      if (!hasOutput && kept.length === 0) {
        return refuse({ kind: 'not-found' } as const);
      }

      const erased = await tx.forget({ type: RUN_SUBJECT_TYPE, id: input.run });

      return done({
        kind: 'forgotten',
        files: kept.length,
        erasedEvents: erased.erasedEvents,
        erasedResults: erased.erasedResults,
        ...(erased.mayLeaveQuotes === true ? { mayLeaveQuotes: true } : {}),
      } as const);
    },
  };
}
