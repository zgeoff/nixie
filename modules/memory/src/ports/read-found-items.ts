import type { Actor, ReadTx, SubjectRef } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { ITEM_SEARCH_LIMIT, MEMORY_ITEM_TYPE } from '../constants.ts';
import { readMemoryItems } from '../items/read-memory-items.ts';
import { readSearchHits } from '../operations/reads/read-search-hits.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';
import { formatAboutWords } from '../utils/format-about-words.ts';

export interface FoundWords {
  readonly subject: SubjectRef;
  readonly words: string;
}

export interface ItemSearchAsk {
  // whose reach the search keeps to
  readonly actor: Pick<Actor, 'id'>;
  readonly query: string;
  readonly encoded: QueryVector;
}

// The items within reach that match a query best, by words and by meaning, each with its whole text.
// It never counts as an item coming up.
export async function readFoundItems(
  tx: ReadTx<MemoryScope>,
  parts: Pick<MemoryParts, 'items' | 'search' | 'agents' | 'readAgentName'>,
  ask: ItemSearchAsk,
): Promise<readonly FoundWords[]> {
  const reach = await parts.agents.readReach(tx.wired, ask.actor);

  if (reach === null) {
    return [];
  }

  const found = await readSearchHits(tx, parts, {
    text: ask.query.trim(),
    vector: ask.encoded,
    limit: ITEM_SEARCH_LIMIT,
    reach,
  });

  const lookups = await readMemoryItems(
    tx,
    parts,
    found.hits.map((hit) => hit.subject.id),
    reach,
  );

  return lookups.flatMap((lookup) =>
    lookup.kind === 'found'
      ? [
          {
            subject: { type: MEMORY_ITEM_TYPE, id: lookup.item.item.id },
            words: formatAboutWords(lookup.item.body.text, lookup.aboutName),
          },
        ]
      : [],
  );
}
