import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { MemoryRefusal, MemoryScope } from '../types.ts';

// Each cited subject must be one the log holds, has not forgotten and the writer can open, so a
// source the item shows is real when it is written. The message counts the records and names none,
// because the model knows them only by short IDs and a full ID would be one it never saw.
export async function readCitedRefusal(
  tx: ReadTx<MemoryScope>,
  sources: readonly SubjectRef[],
  isHidden: (source: SubjectRef) => Promise<boolean>,
): Promise<MemoryRefusal | null> {
  let goneCount = 0;

  for (const source of sources) {
    const state = await tx.readSubjectState(source);

    const isGone = state === 'present' ? await isHidden(source) : true;

    if (isGone) {
      goneCount += 1;
    }
  }

  const named = goneCount === 1 ? 'a record that is' : `${goneCount} records that are`;

  return goneCount === 0
    ? null
    : {
        kind: 'unknown-source',
        message: `sourceIDs names ${named} unknown or forgotten. Set sourceIDs only to IDs the conversation or a tool result shows.`,
      };
}
