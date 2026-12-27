import type { Files } from '@heynixie/files';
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

export function buildForgetRun(
  files: Pick<Files, 'forgetOwn'>,
): Operation<
  CodeScope,
  z.infer<typeof forgetRunInput>,
  z.infer<typeof forgetRunOutput>,
  z.infer<typeof notFound>
> {
  return {
    description:
      'Forgets the record of a code run and what it printed. Files it wrote and messages that sent them stay.',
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

      const streams = await tx.db
        .selectFrom('code_outputs')
        .select('file_id')
        .where('run_id', '=', input.run)
        .where('is_stream', '=', 1)
        .execute();

      for (const stream of streams) {
        await files.forgetOwn(tx.wired, stream.file_id);
      }

      const erased = await tx.forget({ type: RUN_SUBJECT_TYPE, id: input.run });

      return done({
        kind: 'forgotten',
        erasedEvents: erased.erasedEvents,
      } as const);
    },
  };
}
