import { LOCK_KINDS, LOCK_SUBJECT_TYPE } from './constants.ts';
import type { LocksWriteTx } from './types.ts';
import { writeLockPartEnd } from './write-lock-part-end.ts';

// Keeps a recovery copy in place of the one before, which is forgotten in the same write. Returns its
// version.
export async function writeRecoveryCopy(tx: LocksWriteTx, copy: string): Promise<number> {
  const before = await tx.db
    .selectFrom('vault_recovery_copy')
    .select(['version', 'event_id'])
    .executeTakeFirst();

  if (before !== undefined) {
    await writeLockPartEnd(tx, 'vault_recovery_copy', before.event_id);
  }

  const version = (before?.version ?? 0) + 1;

  await tx.append({
    kind: LOCK_KINDS.recoveryCopySet,
    subject: tx.newSubject(LOCK_SUBJECT_TYPE),
    clear: { version },
    copies: [],
    payload: { copy },
  });

  return version;
}
