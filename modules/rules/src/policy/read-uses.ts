import type { SubjectRef } from '@heynixie/kernel';
import type { RuledUse } from '../types.ts';

// Each thing an action uses, by the short ID a rule names it with.
export function readUses(
  uses: readonly SubjectRef[],
  readShortID: (subject: SubjectRef) => Promise<string | null>,
): Promise<readonly RuledUse[]> {
  return Promise.all(uses.map(async (used) => ({ type: used.type, id: await readShortID(used) })));
}
