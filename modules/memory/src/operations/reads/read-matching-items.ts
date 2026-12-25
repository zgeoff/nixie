import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { DEFAULT_MIN_SIMILARITY, MEMORY_ITEM_TYPE } from '../../constants.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import type { MemoryScope } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { readVisibleItems } from './read-visible-items.ts';

export interface MatchingItem {
  readonly subject: SubjectRef;
  readonly words: string;
}

// The most items that another feature's page offers at once.
const MATCHES_SHOWN = 10;

// The active items that match, by words and by meaning, the best first, for another feature's page to
// pick from. It counts as no recall.
export async function readMatchingItems(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'search'>,
  query: string,
  encoded: QueryVector,
): Promise<readonly MatchingItem[]> {
  const visible = await readVisibleItems(tx, { nowMs: tx.nowMs });

  const found = parts.search.readHits({
    text: query,
    query: encoded,
    limit: MATCHES_SHOWN,
    minSimilarity: DEFAULT_MIN_SIMILARITY,
    isVisible: (subject) => visible.has(subject.id),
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
