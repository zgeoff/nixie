import type { LocksWriteTx } from './types.ts';
import { writeIdleLockEnd } from './write-idle-lock-end.ts';
import { writeIdlePairEnd } from './write-idle-pair-end.ts';

// Forgets each lock's key that no secret is under any more, then the key pair once nothing needs it.
// A forget from outside takes a secret and runs nothing of this service, so this finds what it left.
export async function writeIdleLocksEnd(tx: LocksWriteTx): Promise<void> {
  const locks = await tx.db.selectFrom('secrets_locks').select('lock_id').execute();

  for (const lock of locks) {
    await writeIdleLockEnd(tx, lock.lock_id);
  }

  await writeIdlePairEnd(tx);
}
