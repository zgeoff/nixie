import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { KEEPS_RUN } from '../constants.ts';
import type { CodeScope } from '../types.ts';

const readImportedInput = z.strictObject({});
const readImportedOutput = z.object({ hasImported: z.boolean() });

// Says whether any code run came from an earlier system, because a forget can leave what such a run
// printed. It stays true after a forget.
export function buildReadImported(): Operation<
  CodeScope,
  z.infer<typeof readImportedInput>,
  z.infer<typeof readImportedOutput>
> {
  return {
    description: 'Returns whether nixie holds code runs brought over from version 1.',
    input: readImportedInput,
    output: readImportedOutput,
    impact: () => ({ ...KEEPS_RUN, changesData: false }),
    describe: () => ({ sentence: 'Read whether code runs came from version 1', fields: [] }),
    apply: async (tx) => {
      const run = await tx.db
        .selectFrom('code_runs')
        .select('run_id')
        .where('is_imported', '=', 1)
        .limit(1)
        .executeTakeFirst();

      return done({ hasImported: run !== undefined });
    },
  };
}
