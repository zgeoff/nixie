import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import { z } from 'zod';
import type { SearchProvider, WebScope } from '../types.ts';

const disconnectInput = z.strictObject({});

export function buildDisconnect(
  keys: Pick<SecretHandle, 'list' | 'remove'>,
  search: Pick<SearchProvider, 'name'>,
): Operation<WebScope, z.output<typeof disconnectInput>, boolean> {
  return {
    description: 'Stops web search, and erases its key.',
    input: disconnectInput,
    output: z.boolean().describe('Whether it had a key.'),
    impact: () => ({
      changesData: true,
      undoable: false,
      widensAccess: false,
      destinations: [],
      contacts: [],
    }),
    describe: () => ({
      sentence: `Stop web search, and erase its key for ${search.name}`,
      fields: [{ label: 'Provider', value: search.name }],
    }),
    apply: async (tx) => {
      const list = await keys.list(tx);

      for (const key of list.kept) {
        await keys.remove(tx, key.ref);
      }

      return done(list.kept.length > 0);
    },
  };
}
