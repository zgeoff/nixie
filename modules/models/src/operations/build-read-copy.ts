import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { READS_MODELS } from '../constants.ts';
import { readCopyKey } from '../copies/read-copy-key.ts';
import type { ModelsScope } from '../types.ts';

const readCopyInput = z.strictObject({
  requestID: z.string().describe("The request's ID, as models.read-copies gives it."),
});

const readCopyOutput = z.strictObject({ bytes: z.int() });
const readCopyRefusal = z.strictObject({ kind: z.enum(['no-copy', 'damaged']) });

// Decides whether whoever asks may have the copy. The web route then sends its bytes, so no record of
// the action holds them.
export function buildReadCopy(): Operation<
  ModelsScope,
  z.infer<typeof readCopyInput>,
  z.infer<typeof readCopyOutput>,
  z.infer<typeof readCopyRefusal>
> {
  return {
    description: 'Opens the copy of a model request, whose bytes the page then downloads.',
    input: readCopyInput,
    output: readCopyOutput,
    refusal: readCopyRefusal,
    describeRefusal: (refused) =>
      match(refused.kind)
        .with('no-copy', () => 'nixie has no copy of that request.')
        .with('damaged', () => "nixie can't open its record of that copy.")
        .exhaustive(),
    impact: () => READS_MODELS,
    describe: () => ({ sentence: 'Open the copy of a model request', fields: [] }),
    apply: async (tx, input) => {
      const read = await readCopyKey(tx, input.requestID);

      if (read === null || read === 'damaged') {
        return refuse({ kind: read === null ? ('no-copy' as const) : ('damaged' as const) });
      }

      const row = await tx.db
        .selectFrom('models_copies')
        .select('bytes')
        .where('request_id', '=', input.requestID)
        .executeTakeFirstOrThrow();

      return done({ bytes: row.bytes ?? 0 });
    },
  };
}
