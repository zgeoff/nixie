import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import type { CallsScope, SpeechService } from '../types.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

const input = z.strictObject({
  connectionID: z.string().min(1).describe('The account ID from models_read.'),
});

const refusal = z.object({ kind: z.enum(['missing', 'unsupported']) });

export function buildAllow(
  speech: SpeechService,
): Operation<CallsScope, z.infer<typeof input>, null, z.infer<typeof refusal>> {
  return {
    description:
      'Allows an account to carry live voice calls. Choose the account separately in Call settings. Summaries require their own permission.',
    input,
    output: z.null(),
    refusal,
    describeRefusal: (problem) =>
      problem.kind === 'missing'
        ? 'Finish connecting this account.'
        : 'Choose an account that supports live speech.',
    impact: async (given, tx) => {
      const read = await speech.describe(tx.wired, given.connectionID);

      return {
        ...CALL_IMPACTS.changes,
        widensAccess: true,
        uses: read.uses,
        contacts: read.origin === null ? [] : [read.origin],
      };
    },
    describe: async (given, tx) => {
      const read = await speech.describe(tx.wired, given.connectionID);

      return {
        sentence: `Allow live speech for ${read.label} (${read.provider})`,
        fields: [
          { label: 'Use', value: read.disclosure },
          { label: 'Destination', value: read.origin ?? 'Unavailable' },
        ],
        basis: read.basis,
      };
    },
    apply: async (tx, given) => {
      const problem = await speech.allow(tx.wired, given.connectionID, tx.action.id);

      return problem === null ? done(null) : refuse({ kind: problem });
    },
  };
}
