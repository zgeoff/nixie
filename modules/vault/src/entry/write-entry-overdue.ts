import { ENTRY_KINDS, ENTRY_SUBJECT_TYPE } from '../constants.ts';
import { readEntry } from '../state/read-entry.ts';
import type { VaultWriteTx } from '../types.ts';

// Notes that a sign-up is unfinished for too long, once, while it still is.
export async function writeEntryOverdue(
  tx: Pick<VaultWriteTx, 'append' | 'db'>,
  entryID: string,
): Promise<void> {
  const entry = await readEntry(tx, entryID);

  if (entry?.isPending === true) {
    await tx.append({
      kind: ENTRY_KINDS.overdue,
      subject: { type: ENTRY_SUBJECT_TYPE, id: entryID },
    });
  }
}
