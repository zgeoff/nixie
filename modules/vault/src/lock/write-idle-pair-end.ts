import { LOCKS_PROJECTION } from './locks-projection.ts';
import type { Entries, LocksWriteTx } from './types.ts';
import { writeLockPartEnd } from './write-lock-part-end.ts';

// Forgets the key pair and its recovery copy once nothing is locked and no passkey has a copy. While
// anything is locked they stay, because the recovery code opens it. They stay too while the store
// lacks a record of either, because what seems gone may come back at the next start.
export async function writeIdlePairEnd(
  tx: LocksWriteTx,
  entries: Pick<Entries, 'listSealed'>,
): Promise<void> {
  const all = await entries.listSealed(tx);
  const copy = await tx.db.selectFrom('vault_lock_copies').select('passkey_id').executeTakeFirst();
  const isWhole = await tx.readIsWhole([LOCKS_PROJECTION.name]);

  if (all.sealed.length > 0 || copy !== undefined || !all.isWhole || !isWhole) {
    return;
  }

  for (const table of ['vault_lock_pair', 'vault_recovery_copy'] as const) {
    const rows = await tx.db.selectFrom(table).select('event_id').execute();

    for (const row of rows) {
      await writeLockPartEnd(tx, table, row.event_id);
    }
  }
}
