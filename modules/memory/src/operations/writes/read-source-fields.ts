import type { DescriptionField, ReadTx, SubjectRef } from '@heynixie/kernel';
import { readShownSources } from '../../items/read-shown-sources.ts';
import type { MemoryScope } from '../../types.ts';
import type { MemoryParts } from '../types.ts';

// The line of a card that names what a fact comes from, or none without a source.
export async function readSourceFields(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  sources: readonly SubjectRef[],
): Promise<readonly DescriptionField[]> {
  if (sources.length === 0) {
    return [];
  }

  const shown = await readShownSources(tx, parts, sources, null);

  const words = shown.map((source) =>
    source.isForgotten
      ? 'something forgotten since'
      : (source.words ?? 'a record whose words nixie does not show here'),
  );

  return [{ label: sources.length === 1 ? 'Source' : 'Sources', value: words.join('\n') }];
}
