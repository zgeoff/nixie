import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { sourceField } from '../inputs/content-fields.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope, ShownSource } from '../types.ts';

// Each cited subject with the distribution's words for it, or shown as forgotten once it is gone. The
// item stays either way.
export async function readShownSources(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  sources: readonly SubjectRef[],
  action: ActionOrigin | null,
): Promise<readonly ShownSource[]> {
  const shown: ShownSource[] = [];

  for (const source of sources) {
    const isForgotten = await tx.readIsErased(source);

    shown.push({
      source: sourceField.parse(source),
      isForgotten,
      words: isForgotten ? null : await parts.describeRecord(tx.wired, action, source),
    });
  }

  return shown;
}
