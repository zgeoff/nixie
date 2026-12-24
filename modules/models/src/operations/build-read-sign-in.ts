import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_MODELS } from '../constants.ts';
import { readSignIn } from '../sign-in/read-sign-in.ts';
import type { ModelsScope } from '../types.ts';

const readSignInInput = z.strictObject({
  provider: z.string().describe("The provider's ID, as models.read gives it."),
});

const readSignInOutput = z
  .object({
    address: z.string().describe('The page to open.'),
    code: z.string().describe('What to type there.'),
    endsAtMs: z.int().describe('When the code runs out.'),
  })
  .nullable()
  .describe('null while no code waits to be typed.');

// The one place that shows a code. The log keeps nothing of it.
export function buildReadSignIn(): Operation<
  ModelsScope,
  z.infer<typeof readSignInInput>,
  z.infer<typeof readSignInOutput>
> {
  return {
    description: 'Shows the code to type at a model provider while a sign-in waits for it.',
    input: readSignInInput,
    output: readSignInOutput,
    impact: () => READS_MODELS,
    describe: () => ({
      sentence: 'Show the code of a sign-in',
      fields: [],
      approvingChangesNothing: true,
    }),
    secret: { output: ['code'] },
    isPrivate: () => true,
    sources: () => [],
    apply: async (tx, input) => {
      const signIn = await readSignIn(tx, input.provider);

      if (signIn?.state !== 'waiting' || signIn.endsAtMs <= tx.nowMs) {
        return done(null);
      }

      return done({ address: signIn.address, code: signIn.code, endsAtMs: signIn.endsAtMs });
    },
  };
}
