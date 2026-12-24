import type { LocksWriteTx } from './types.ts';
import { writeIdlePairEnd } from './write-idle-pair-end.ts';
import { writeLockPartEnd } from './write-lock-part-end.ts';

// Forgets a lock's key once no secret is under it. While a projection lacks an event, the secret that
// seems gone may come back, so the key stays until a round after the rebuild.
export async function writeIdleLockEnd(tx: LocksWriteTx, lockID: string): Promise<void> {
  const locked = await tx.db
    .selectFrom('secrets_secret_current')
    .select('ref')
    .where('lock_id', '=', lockID)
    .executeTakeFirst();

  const isWhole = await tx.readIsWhole();

  if (locked !== undefined || !isWhole) {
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
