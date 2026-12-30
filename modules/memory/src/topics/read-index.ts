import type { ReadTx } from '@heynixie/kernel';
import { readLabelRows } from '../items/read-label-rows.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';
import { buildIndex } from './build-index.ts';
import type { MemoryIndex } from './build-index.ts';

// The index of the active items, or an empty one when the index is off.
export async function readIndex(tx: ReadTx<MemoryScope>, parts: MemoryParts): Promise<MemoryIndex> {
  if (parts.index.tokens === 0) {
    return { topics: [], leftOut: { topics: 0, items: 0 } };
  }

  const rows = await readLabelRows(tx, parts.labels);

  return buildIndex(
    rows.filter((row) => row.state === 'active'),
    {
      tokens: parts.index.tokens,
      openTopicItems: parts.index.openTopicItems,
      ownerName: parts.ownerName,
    },
  );
}
