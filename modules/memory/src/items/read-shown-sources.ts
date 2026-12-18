import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { sourceField } from '../inputs/content-fields.ts';
import type { MemoryScope, ShownSource } from '../types.ts';

// Each cited subject, shown as forgotten once it is gone. The item stays either way.
export async function readShownSources(
  tx: ReadTx<MemoryScope>,
  sources: readonly SubjectRef[],
): Promise<readonly ShownSource[]> {
  const shown: ShownSource[] = [];

  for (const source of sources) {
    const state = await tx.readSubjectState(source);

    shown.push({ source: sourceField.parse(source), isForgotten: state === 'erased' });
  }

  return shown;
}
