import type { LockOptions, LocksWriteTx } from './types.ts';
import { writeLockPartEnd } from './write-lock-part-end.ts';

// Forgets the copy of each passkey that ended while the distribution left the vault out, when no hook
// told the vault. A passkey that nixie holds no record of keeps its copy, because the record may come
// back.
export async function writeEndedCopies(
  tx: LocksWriteTx,
  options: Pick<LockOptions, 'hasPasskeyEnded'>,
): Promise<void> {
  const copies = await tx.db
    .selectFrom('vault_lock_copies')
    .select(['passkey_id', 'event_id'])
    .execute();

  for (const copy of copies) {
    const hasEnded = await options.hasPasskeyEnded(tx.wired, copy.passkey_id);

    if (hasEnded) {
      await writeLockPartEnd(tx, 'vault_lock_copies', copy.event_id);
    }
  }
}
