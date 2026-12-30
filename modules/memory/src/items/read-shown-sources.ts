import type { ActionOrigin, ReadTx, SubjectRef } from '@heynixie/kernel';
import { sourceField } from '../inputs/content-fields.ts';
import type { MemoryParts } from '../operations/types.ts';
import type { MemoryScope, ShownSource } from '../types.ts';
import { makeHiddenProbe } from './make-hidden-probe.ts';

// Each cited subject with the distribution's words for it, or shown as forgotten once it is gone. A
// subject that the action's actor can't open shows its type alone. The item stays either way.
export async function readShownSources(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  sources: readonly SubjectRef[],
  action: ActionOrigin | null,
): Promise<readonly ShownSource[]> {
  const isHidden = action === null ? null : makeHiddenProbe(tx, parts, action.actor);
  const shown: ShownSource[] = [];

  for (const source of sources) {
    const isOutOfReach = isHidden === null ? false : await isHidden(source);

    if (isOutOfReach) {
      shown.push({ source: null, hiddenType: source.type, isForgotten: false, words: null });
      continue;
    }

    const isForgotten = await tx.readIsErased(source);

    shown.push({
      source: sourceField.parse(source),
      isForgotten,
      words: isForgotten ? null : await parts.describeRecord(tx.wired, action, source),
    });
  }

  return shown;
}
