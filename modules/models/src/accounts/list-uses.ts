import type { ReadTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';

export async function listUses(tx: ReadTx<ModelsScope>, connectionID: string) {
  const rows = await tx.db
    .selectFrom('models_grants')
    .select(['purpose', 'grant_id'])
    .where('connection_id', '=', connectionID)
    .orderBy('purpose')
    .execute();

  return rows.map((row) => row.purpose);
}
