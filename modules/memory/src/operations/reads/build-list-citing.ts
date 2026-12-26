import { done, field } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { MAX_GIST_LENGTH, READS_MEMORY } from '../../constants.ts';
import { listCitingInput } from '../../inputs/list-citing-input.ts';
import type { ListCitingInput } from '../../inputs/list-citing-input.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryScope } from '../../types.ts';
import { countCodePoints } from '../../utils/count-code-points.ts';
import { sliceCodePoints } from '../../utils/slice-code-points.ts';
import type { MemoryParts } from '../types.ts';

const MAX_CITING_ITEMS = 20;

const citingItem = z.object({
  itemID: field.id('memory.item'),
  shortID: z.string(),
  gist: z.string(),
});

const listCitingOutput = z.object({ items: z.array(citingItem), count: z.int() });

// The items whose current version cites a record, which stay when the record is forgotten.
export function buildListCiting(
  parts: MemoryParts,
): Operation<MemoryScope, ListCitingInput, z.infer<typeof listCitingOutput>> {
  return {
    description:
      'Lists the memory items that cite a record, the newest first, and how many there are.',
    input: listCitingInput,
    output: listCitingOutput,
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'List what in memory cites a record', fields: [] }),
    apply: async (tx, input) => {
      const rows = await tx.db
        .selectFrom('memory_citations as cited')
        .innerJoin('memory_item_items as item', (join) =>
          join
            .onRef('item.item_id', '=', 'cited.item_id')
            .onRef('item.version', '=', 'cited.version'),
        )
        .select('item.item_id')
        .where('cited.source_type', '=', input.subject.type)
        .where('cited.source_id', '=', input.subject.id)
        .where('item.is_forgotten', '=', 0)
        .orderBy('item.created_at_ms', 'desc')
        .orderBy('item.item_id')
        .execute();

      const lookups = await readMemoryItems(
        tx,
        parts.items,
        rows.slice(0, MAX_CITING_ITEMS).map((row) => row.item_id),
      );

      return done({
        items: lookups.flatMap((lookup) =>
          lookup.kind === 'found'
            ? [
                {
                  itemID: toItemID(lookup.item.item.id),
                  shortID: lookup.item.shortID,
                  gist: cutLine(parts.scrubText(lookup.item.body.gist || lookup.item.body.text)),
                },
              ]
            : [],
        ),
        count: rows.length,
      });
    },
  };
}

// An imported item can have no gist, so the start of its text stands for it.
function cutLine(text: string): string {
  return countCodePoints(text) > MAX_GIST_LENGTH
    ? `${sliceCodePoints(text, 0, MAX_GIST_LENGTH)}…`
    : text;
}
