import { LOCK_KINDS, LOCK_SUBJECT_TYPE } from './constants.ts';
import type { LockCopy, LocksWriteTx } from './types.ts';
import { writeLockPartEnd } from './write-lock-part-end.ts';

// Keeps a passkey's copy of the lock's private half, in place of the one it had.
export async function writeLockCopy(tx: LocksWriteTx, copy: LockCopy): Promise<void> {
  const before = await tx.db
    .selectFrom('vault_lock_copies')
    .select('event_id')
    .where('passkey_id', '=', copy.passkeyID)
    .executeTakeFirst();

  if (before !== undefined) {
    await writeLockPartEnd(tx, 'vault_lock_copies', before.event_id);
  }

  await tx.append({
    kind: LOCK_KINDS.copyAdded,
    subject: tx.newSubject(LOCK_SUBJECT_TYPE),
    clear: { passkeyID: copy.passkeyID },
    copies: [],
    payload: { copy: copy.copy },
  });
}
