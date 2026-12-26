import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export async function createToolUsesTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('calls_tool_uses')
    .addColumn('call_id', 'text', (column) => column.notNull())
    .addColumn('tool_use_id', 'text', (column) => column.notNull())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addColumn('seq', 'integer', (column) => column.notNull())
    .addColumn('kind', 'text', (column) => column.notNull())
    .addColumn('copies', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('calls_tool_uses_key', ['call_id', 'tool_use_id'])
    .modifyEnd(sql`strict`)
    .execute();
}
