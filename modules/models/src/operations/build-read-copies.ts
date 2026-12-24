import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_MODELS } from '../constants.ts';
import type { ModelsScope } from '../types.ts';

const MOST_COPIES = 200;

const readCopiesInput = z.strictObject({
  threadID: z.string().describe("The thread's ID."),
  untilMs: field
    .time()
    .exactOptional()
    .describe('Lists the copies kept up to this time. Pass the last atMs to read further back.'),
});

const readCopiesOutput = z.array(
  z.strictObject({ requestID: z.string(), atMs: field.time(), bytes: z.int() }),
);

// Lists the copies of one thread's requests, and opens none.
export function buildReadCopies(): Operation<
  ModelsScope,
  z.infer<typeof readCopiesInput>,
  z.infer<typeof readCopiesOutput>
> {
  return {
    description: `Lists the newest ${String(MOST_COPIES)} copies of a thread's model requests, newest first.`,
    input: readCopiesInput,
    output: readCopiesOutput,
    impact: () => READS_MODELS,
    describe: (input) => ({
      sentence: `List the copies of the model requests of ${input.threadID}`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const rows = await tx.db
        .selectFrom('models_copies')
        .select(['request_id', 'kept_at_ms', 'bytes'])
        .where('thread_id', '=', input.threadID)
        .where('state', '=', 'kept')
        .where('kept_at_ms', '<=', input.untilMs ?? tx.nowMs)
        .orderBy('kept_at_ms', 'desc')
        .orderBy('request_id')
        .limit(MOST_COPIES)
        .execute();

      return done(
        rows.map((row) => ({
          requestID: row.request_id,
          atMs: row.kept_at_ms ?? 0,
          bytes: row.bytes ?? 0,
        })),
      );
    },
  };
}
