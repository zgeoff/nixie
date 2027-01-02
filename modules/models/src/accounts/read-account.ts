import type { ReadTx } from '@heynixie/kernel';
import type { ModelsScope } from '../types.ts';

export function readAccount(tx: Pick<ReadTx<ModelsScope>, 'db'>, connectionID: string) {
  return tx.db
    .selectFrom('models_connections')
    .selectAll()
    .where('connection_id', '=', connectionID)
    .where('retired', '=', 0)
    .executeTakeFirst();
}
