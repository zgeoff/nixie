import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { ITEM_SEARCH_LIMIT, MEMORY_ITEM_TYPE } from '../constants.ts';
import { readMemoryItems } from '../items/read-memory-items.ts';
import { readSearchHits } from '../operations/reads/read-search-hits.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';

export interface FoundWords {
  readonly subject: SubjectRef;
  readonly words: string;
}

// The items that match a query best, by words and by meaning, each with its whole text. It never
// counts as an item coming up.
export async function readFoundItems(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'search'>,
  query: string,
  encoded: QueryVector,
): Promise<readonly FoundWords[]> {
  const found = await readSearchHits(tx, parts, {
    text: query.trim(),
    vector: encoded,
    limit: ITEM_SEARCH_LIMIT,
  });

  const lookups = await readMemoryItems(
    tx,
    parts.items,
    found.hits.map((hit) => hit.subject.id),
  );

  return lookups.flatMap((lookup) =>
    lookup.kind === 'found'
      ? [
          {
            subject: { type: MEMORY_ITEM_TYPE, id: lookup.item.item.id },
            words: lookup.item.body.text,
          },
        ]
      : [],
  );
}
