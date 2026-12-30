import type { ReadTx } from '@heynixie/kernel';
import type { SearchHit } from '@heynixie/search';
import type { Reach } from '@heynixie/versions';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import type { MemoryScope, RecalledItem } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { readRecalledItems } from './read-recalled-items.ts';
import type { RecallShape } from './read-recalled-items.ts';

// Each hit as recall shows it, with its score, in search's order.
export async function readHitItems(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  hits: readonly SearchHit[],
  shape: Omit<RecallShape, 'searches'> & { readonly reach: Reach },
): Promise<RecalledItem[]> {
  const lookups = await readMemoryItems(
    tx,
    parts,
    hits.map((hit) => hit.subject.id),
    shape.reach,
  );

  return readRecalledItems(tx, parts, lookups, {
    ...shape,
    searches: hits.map((hit) => ({
      ...(hit.score === undefined ? {} : { score: hit.score }),
      ...(hit.similarity === undefined ? {} : { similarity: hit.similarity }),
    })),
  });
}
