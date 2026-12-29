import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import { z } from 'zod';
import type { SearchProvider, WebScope } from '../types.ts';
import { readSearchKey } from './read-search-key.ts';

// The secrets service cuts a key out of what a provider answers only from this length, and it can't
// tell one that is a number from any other number.
const MIN_KEY_CHARS = 8;

const connectInput = z.strictObject({
  key: z
    .string()
    .trim()
    .min(MIN_KEY_CHARS)
    .regex(/^[!-~]+$/u, 'paste the key alone, with no space or line break in it')
    .regex(/[^\d.+eE-]/u, 'paste a key that has more in it than a number')
    .describe('The key to paste.'),
});

const connectOutput = z.object({ isReplaced: z.boolean() });

// Keeps the key with no request. It goes only to the provider's address for searches.
export function buildConnect(
  keys: Pick<SecretHandle, 'list' | 'put'>,
  search: Pick<SearchProvider, 'address' | 'name'>,
): Operation<WebScope, z.output<typeof connectInput>, z.output<typeof connectOutput>> {
  const address = new URL(search.address);

  const sites = {
    origins: [address.origin],
    paths: [address.pathname],
    methods: ['POST' as const],
    placement: { kind: 'header', header: 'authorization', scheme: 'bearer' } as const,
  };

  return {
    description:
      'Sets or replaces the key for web search. {{ owner.nameAtSentenceStart }} can approve it on a card. A key pasted in chat stays in that transcript.',
    input: connectInput,
    output: connectOutput,
    secret: { input: ['key'] },
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: true,
      destinations: [],
      contacts: [address.origin],
    }),
    describe: () => ({
      sentence: `Connect web search with a key for ${search.name}`,
      fields: [{ label: 'Provider', value: search.name }],
    }),
    apply: async (tx, input) => {
      const kept = await readSearchKey(keys, tx);

      await keys.put(tx, {
        ...(kept === null ? { label: 'the key of web search' } : { ref: kept.ref }),
        value: input.key,
        sites,
      });

      return done({ isReplaced: kept !== null });
    },
  };
}
