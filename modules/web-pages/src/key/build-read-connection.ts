import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import { z } from 'zod';
import { NOTHING_REACHED } from '../constants.ts';
import type { SearchProvider, WebScope } from '../types.ts';
import { readSearchKey } from './read-search-key.ts';

const connectionInput = z.strictObject({});

const connectionOutput = z.object({
  isConnected: z.boolean(),
  provider: z.string(),
  fingerprint: z
    .string()
    .nullable()
    .describe('8 hex digits that tell two keys apart. Null with no key, or one nixie cannot open.'),
});

export function buildReadConnection(
  keys: Pick<SecretHandle, 'list'>,
  search: Pick<SearchProvider, 'name'>,
): Operation<WebScope, z.output<typeof connectionInput>, z.output<typeof connectionOutput>> {
  return {
    description: 'Says whether web search has a key, and which.',
    input: connectionInput,
    content: [],
    output: connectionOutput,
    impact: () => NOTHING_REACHED,
    describe: () => ({ sentence: 'Look whether web search is connected', fields: [] }),
    apply: async (tx) => {
      const key = await readSearchKey(keys, tx);

      return done({
        isConnected: key !== null,
        provider: search.name,
        fingerprint: key?.fingerprint ?? null,
      });
    },
  };
}
