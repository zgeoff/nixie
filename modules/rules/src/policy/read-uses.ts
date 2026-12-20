import type { SubjectRef, WiredRead } from '@heynixie/kernel';
import type { RuledUse } from '../types.ts';

export type ReadShortID = (subject: SubjectRef, wired: WiredRead) => Promise<string | null>;

// Each thing an action uses, by the short ID a rule names it with, read in the policy's own
// transaction.
export function readUses(
  wired: WiredRead,
  uses: readonly SubjectRef[],
  readShortID: ReadShortID,
): Promise<readonly RuledUse[]> {
  return Promise.all(
    uses.map(async (used) => ({ type: used.type, id: await readShortID(used, wired) })),
  );
}
