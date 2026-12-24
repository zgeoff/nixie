import type { LocksWriteTx } from './types.ts';
import { writeIdlePairEnd } from './write-idle-pair-end.ts';
import { writeLockPartEnd } from './write-lock-part-end.ts';

// Forgets a lock's key once no secret is under it.
export async function writeIdleLockEnd(tx: LocksWriteTx, lockID: string): Promise<void> {
  const locked = await tx.db
    .selectFrom('secrets_secret_current')
    .select('ref')
    .where('lock_id', '=', lockID)
    .executeTakeFirst();

  if (locked !== undefined) {
    return;
  }

  const lock = await tx.db
    .selectFrom('secrets_locks')
    .select('event_id')
    .where('lock_id', '=', lockID)
    .executeTakeFirst();

  if (lock !== undefined) {
    await writeLockPartEnd(tx, 'secrets_locks', lock.event_id);
  }

  await writeIdlePairEnd(tx);
}
