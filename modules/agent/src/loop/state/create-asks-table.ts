import type { Kysely } from 'kysely';
import { sql } from 'kysely';

// The asks that are out now, so a start can end those that nixie stopped with. No row holds a word of
// an ask.
export async function createAsksTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('agent_asks')
    .addColumn('request_id', 'text', (column) => column.primaryKey())
    .addColumn('feature', 'text', (column) => column.notNull())
    .addColumn('role', 'text', (column) => column.notNull())
    .addColumn('provider', 'text', (column) => column.notNull())
    .addColumn('model', 'text', (column) => column.notNull())
    .addColumn('started_at_ms', 'integer', (column) => column.notNull())
    .addColumn('started_seq', 'integer', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}
