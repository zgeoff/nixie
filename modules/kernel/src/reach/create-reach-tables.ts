import type { Kysely } from 'kysely';

export async function createReachTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_reach_rulings')
    .addColumn('work', 'text', (column) => column.notNull())
    .addColumn('place', 'text', (column) => column.notNull())
    .addColumn('ruling', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_reach_rulings_key', ['work', 'place'])
    .execute();
}
