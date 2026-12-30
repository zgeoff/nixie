import type { ReadTx } from '@heynixie/kernel';
import type { QueryVector, SearchResult } from '@heynixie/search';
import type { Reach, Whose } from '@heynixie/versions';
import { DEFAULT_MIN_SIMILARITY } from '../../constants.ts';
import { readHeldMemory } from '../../items/read-held-memory.ts';
import type { MemoryScope, MemorySubject } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { readVisibleItems } from './read-visible-items.ts';

export interface MemoryQuery {
  readonly text: string;
  readonly vector: QueryVector;
  readonly limit: number;
  readonly subjects?: readonly MemorySubject[] | undefined;
  readonly reach: Reach;
  readonly whose?: Whose | undefined;
}

// The active items within reach that match a query, best first, by words and by meaning.
export async function readSearchHits(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'search' | 'items' | 'agents'>,
  query: MemoryQuery,
): Promise<SearchResult> {
  const visible = await readVisibleItems(tx, {
    nowMs: tx.nowMs,
    ...(query.subjects === undefined ? {} : { subjects: query.subjects }),
  });

  const held = await readHeldMemory(tx, parts, { reach: query.reach, whose: query.whose });

  return parts.search.readHits({
    text: query.text,
    query: query.vector,
    limit: query.limit,
    minSimilarity: DEFAULT_MIN_SIMILARITY,
    isVisible: (subject) => visible.has(subject.id) && held.has(subject.id),
  });
}
