import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_ACCOUNTS } from '../constants.ts';
import { readClient } from '../state/read-client.ts';
import type { GoogleOptions, GoogleScope } from '../types.ts';

const setupInput = z.strictObject({});

const setupOutput = z.object({
  returnURL: z
    .string()
    .nullable()
    .describe(
      'The return address to give your Google client, or null while nixie has no web address.',
    ),
  origin: z
    .string()
    .nullable()
    .describe("nixie's web origin, or null while nixie has no web address."),
  clientID: z.string().nullable().describe('The client that is set, or null for none.'),
});

export function buildReadSetup(
  options: Pick<GoogleOptions, 'returnURL'>,
): Operation<GoogleScope, z.infer<typeof setupInput>, z.infer<typeof setupOutput>> {
  const returnURL = options.returnURL;

  return {
    description: 'Reads what a Google client needs to know of nixie, and which client is set.',
    input: setupInput,
    output: setupOutput,
    impact: () => READS_ACCOUNTS,
    describe: () => ({ sentence: 'Read how Google is set up', fields: [] }),
    apply: async (tx) => {
      const client = await readClient(tx);

      return done({
        returnURL,
        origin: returnURL === null ? null : new URL(returnURL).origin,
        clientID: client?.clientID ?? null,
      });
    },
  };
}
