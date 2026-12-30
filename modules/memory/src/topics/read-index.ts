import type { ReadTx } from '@heynixie/kernel';
import type { Reach } from '@heynixie/versions';
import { readLabelRows } from '../items/read-label-rows.ts';
import type { LabelRow } from '../items/read-label-rows.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope } from '../types.ts';
import { flattenText } from '../utils/flatten-text.ts';
import { buildIndex } from './build-index.ts';
import type { MemoryIndex } from './build-index.ts';

// The index of the active items within reach, or an empty one when the index is off.
export async function readIndex(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  reach: Reach,
): Promise<MemoryIndex> {
  if (parts.index.tokens === 0) {
    return { topics: [], leftOut: { topics: 0, items: 0 } };
  }

  const rows = await readLabelRows(tx, parts, { reach });

  return buildIndex(
    rows.filter((row) => row.state === 'active').map((row) => toScrubbedRow(row, parts.scrubText)),
    {
      tokens: parts.index.tokens,
      openTopicItems: parts.index.openTopicItems,
      ownerName: parts.ownerName,
    },
  );
}

// Scrubbed before the layout, which wraps, cuts and collapses spaces. A value can match the words as
// typed or only with their spaces collapsed, so both forms are scrubbed. Words that hold no value keep
// their spaces, because two topics can differ by those alone.
function toScrubbedRow(row: LabelRow, scrubText: (text: string) => string): LabelRow {
  const scrubBothForms = (text: string): string => {
    const typed = scrubText(text);
    const flat = flattenText(typed);
    const scrubbed = scrubText(flat);

    return scrubbed === flat ? typed : scrubbed;
  };

  return { ...row, gist: scrubBothForms(row.gist), topic: scrubBothForms(row.topic) };
}
