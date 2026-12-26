import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export async function createListenerTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('recordings_listener')
    .addColumn('id', 'integer', (column) => column.primaryKey().check(sql`id = 1`))
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('key_ref', 'text', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
