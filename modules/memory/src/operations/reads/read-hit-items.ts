import type { ReadTx } from '@heynixie/kernel';
import type { SearchHit } from '@heynixie/search';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import type { MemoryScope, RecalledItem } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { readRecalledItem } from './read-recalled-item.ts';

// Each hit as recall shows it, with its score, in search's order.
export async function readHitItems(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  hits: readonly SearchHit[],
  includeHistory: boolean,
): Promise<RecalledItem[]> {
  const items: RecalledItem[] = [];

  for (const hit of hits) {
    const lookup = await readMemoryItem(tx, parts.items, hit.subject.id);

    const search = {
      ...(hit.score === undefined ? {} : { score: hit.score }),
      ...(hit.similarity === undefined ? {} : { similarity: hit.similarity }),
    };

    if (lookup.kind === 'found') {
      const item = await readRecalledItem(tx, parts.items, lookup, { includeHistory, search });

      items.push(item);
    }
  }

  return items;
}
