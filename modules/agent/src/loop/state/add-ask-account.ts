import type { Kysely } from 'kysely';

export async function addAskAccount(db: Kysely<unknown>) {
  for (const column of ['connection_id', 'grant_id', 'account_purpose', 'price_basis']) {
    await db.schema.alterTable('agent_asks').addColumn(column, 'text').execute();
  }
}
