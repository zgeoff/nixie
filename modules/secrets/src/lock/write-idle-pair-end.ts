import { SECRETS_PROJECTION_NAME } from './constants.ts';
import { LOCKS_PROJECTION } from './locks-projection.ts';
import type { LocksWriteTx } from './types.ts';
import { writeLockPartEnd } from './write-lock-part-end.ts';

// Forgets the key pair and its recovery copy once nothing is locked and no passkey has a copy. While
// anything is locked they stay, because the recovery code opens it. They stay too while either
// projection lacks an event, because what seems gone may come back at the next start.
export async function writeIdlePairEnd(tx: LocksWriteTx): Promise<void> {
  const locked = await tx.db
    .selectFrom('secrets_secret_current')
    .select('ref')
    .where('lock_id', 'is not', null)
    .executeTakeFirst();

  const copy = await tx.db
    .selectFrom('secrets_lock_copies')
    .select('passkey_id')
    .executeTakeFirst();

  const isWhole = await tx.readIsWhole([SECRETS_PROJECTION_NAME, LOCKS_PROJECTION.name]);

  if (locked !== undefined || copy !== undefined || !isWhole) {
    return;
  }

  for (const table of ['secrets_lock_pair', 'secrets_recovery_copy'] as const) {
    const rows = await tx.db.selectFrom(table).select('event_id').execute();

    for (const row of rows) {
      await writeLockPartEnd(tx, table, row.event_id);
    }
  }
}
