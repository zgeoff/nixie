import { done, field } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { z } from 'zod';
import { MAX_QUERY_LENGTH, READS_MOMENTS } from '../constants.ts';
import { readAsker } from '../reads/read-asker.ts';
import type { MomentParts } from '../types.ts';

const findItemsInput = z.strictObject({
  query: z
    .string()
    .max(MAX_QUERY_LENGTH)
    .regex(/\S/u, 'a search needs at least one word')
    .describe('What to look for, in words or by what it means.'),
});

const foundItem = z.strictObject({ subject: field.subject(), words: z.string() });
const findItemsOutput = z.strictObject({ items: z.array(foundItem) });

// The items that a moment may link to, for the user's page to pick from.
export function buildFindItems(parts: MomentParts) {
  const linked = parts.options.linked;

  return parts.kit.operation({
    description: 'Finds the items that a moment can link to, best match first.',
    input: findItemsInput,
    content: ['query'],
    output: findItemsOutput,
    impact: () => READS_MOMENTS,
    describe: () => ({ sentence: 'Find an item to link to a moment', fields: [] }),
    prepare: (input): Promise<QueryVector | null> =>
      linked === null ? Promise.resolve(null) : linked.search.encode(input.query.trim()),
    apply: async (tx, input, encoded) => {
      // an actor with no reach is refused, rather than told that nothing matches
      await readAsker(tx, parts.options, tx.action.actor);

      if (linked === null || encoded === null) {
        return done({ items: [] });
      }

      const items = await linked.search.read(tx.wired, tx.action, input.query.trim(), encoded);

      const itemID = field.subject(parts.options.linksTo);

      return done({
        items: items.map((item) => ({ subject: itemID.parse(item.subject), words: item.words })),
      });
    },
  });
}
