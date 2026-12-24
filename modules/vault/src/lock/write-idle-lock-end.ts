import type { Entries, LocksWriteTx } from './types.ts';
import { writeIdlePairEnd } from './write-idle-pair-end.ts';
import { writeLockPartEnd } from './write-lock-part-end.ts';

// Forgets a lock's key once no secret is under it. While the store lacks a record of a secret, one that
// seems gone may come back, so the key stays.
export async function writeIdleLockEnd(
  tx: LocksWriteTx,
  entries: Pick<Entries, 'listSealed'>,
  lockID: string,
): Promise<void> {
  const all = await entries.listSealed(tx);

  if (!all.isWhole || all.sealed.some((secret) => secret.keyID === lockID)) {
    return;
  }

  const lock = await tx.db
    .selectFrom('vault_locks')
    .select('event_id')
    .where('lock_id', '=', lockID)
    .executeTakeFirst();

  if (lock !== undefined) {
    await writeLockPartEnd(tx, 'vault_locks', lock.event_id);
  }

  await writeIdlePairEnd(tx, entries);
}
