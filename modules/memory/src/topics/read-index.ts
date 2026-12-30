import type { ReadTx } from '@heynixie/kernel';
import { readLabelRows } from '../items/read-label-rows.ts';
import type { LabelRow } from '../items/read-label-rows.ts';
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
    rows.filter((row) => row.state === 'active').map((row) => toScrubbedRow(row, parts.scrubText)),
    {
      tokens: parts.index.tokens,
      openTopicItems: parts.index.openTopicItems,
      ownerName: parts.ownerName,
    },
  );
}

// Scrubbed before the layout, which wraps, cuts and collapses spaces, so a value found only in the
// laid-out words would pass.
function toScrubbedRow(row: LabelRow, scrubText: (text: string) => string): LabelRow {
  return { ...row, gist: scrubText(row.gist), topic: scrubText(row.topic) };
}
