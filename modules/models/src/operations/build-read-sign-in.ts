import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_MODELS } from '../constants.ts';
import { readSignIn } from '../sign-in/read-sign-in.ts';
import type { ModelsScope } from '../types.ts';

const readSignInInput = z.strictObject({
  connectionID: z.string().describe('The account ID from models_read.'),
});

const readSignInOutput = z
  .object({
    address: z.string().describe('The page to open.'),
    code: z.string().describe('What to type there.'),
    endsAtMs: z.int().describe('When the code runs out.'),
  })
  .nullable()
  .describe('null while no code waits to be typed.');

export function buildReadSignIn(): Operation<
  ModelsScope,
  z.infer<typeof readSignInInput>,
  z.infer<typeof readSignInOutput>
> {
  return {
    description:
      'Returns the page and pairing code for one model account, or null while no code is available. Use it when models_read shows a sign-in in progress. Give both to {{ owner.name }} to finish signing in.',
    input: readSignInInput,
    output: readSignInOutput,
    impact: () => READS_MODELS,
    describe: () => ({ sentence: 'Show the code of a sign-in', fields: [] }),
    sources: () => [],
    apply: async (tx, input) => {
      const signIn = await readSignIn(tx, input.connectionID);

      if (signIn?.state !== 'waiting' || signIn.endsAtMs <= tx.nowMs) {
        return done(null);
      }

      return done({ address: signIn.address, code: signIn.code, endsAtMs: signIn.endsAtMs });
    },
  };
}
