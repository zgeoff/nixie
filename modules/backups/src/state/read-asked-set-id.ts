import type { ReadTx } from '@heynixie/kernel';
import type { BackupsScope } from '../types.ts';

// The set that the user asked for and that nixie has not made yet, by its ID, or null.
export async function readAskedSetID(tx: Pick<ReadTx<BackupsScope>, 'db'>): Promise<string | null> {
  const row = await tx.db
    .selectFrom('backups_sets')
    .select('set_id')
    .where('state', '=', 'asked')
    .limit(1)
    .executeTakeFirst();

  return row?.set_id ?? null;
}
