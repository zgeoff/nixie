import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { MEMORY_ITEM_TYPE, READS_MEMORY } from '../../constants.ts';
import { readVersionsInput } from '../../inputs/read-versions-input.ts';
import type { ReadVersionsInput } from '../../inputs/read-versions-input.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryScope } from '../../types.ts';
import type { MemoryParts } from '../types.ts';

const readVersion = z.object({
  itemID: field.id('memory.item'),
  shortID: z.string(),
  version: z.int(),

  // null once the item is forgotten, or when its words can't be read
  text: z.string().nullable(),
});

const readVersionsOutput = z.object({ versions: z.array(readVersion) });

// The items that a turn was shown, each with its words as they were then. A name that nixie never knew
// is left out.
export function buildReadVersions(
  parts: MemoryParts,
): Operation<MemoryScope, ReadVersionsInput, z.infer<typeof readVersionsOutput>> {
  return {
    description: 'Reads the text of memory items at the versions given.',
    input: readVersionsInput,
    output: readVersionsOutput,
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'Read earlier versions of memory items', fields: [] }),
    apply: async (tx, input) => {
      const rows = await tx.db
        .selectFrom('memory_item_items')
        .select(['item_id', 'short_id'])
        .where(
          'item_id',
          'in',
          input.versions.map((wanted) => wanted.itemID),
        )
        .execute();

      const shortIDs = new Map(rows.map((row) => [row.item_id, row.short_id]));

      const versions: z.infer<typeof readVersionsOutput>['versions'] = [];

      for (const wanted of input.versions) {
        const shortID = shortIDs.get(wanted.itemID);

        if (shortID !== undefined) {
          const subject = { type: MEMORY_ITEM_TYPE, id: wanted.itemID };

          const read = await parts.items.read(tx, subject, wanted.version);

          versions.push({
            itemID: toItemID(wanted.itemID),
            shortID,
            version: wanted.version,
            text: read.kind === 'found' ? read.item.body.text : null,
          });
        }
      }

      return done({ versions });
    },
  };
}
