import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export async function createInstallationTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_installation')
    .addColumn('singleton', 'integer', (column) => column.primaryKey())
    .addColumn('installation_id', 'text', (column) => column.notNull().unique())
    .addColumn('state', 'text', (column) => column.notNull())
    .addColumn('actors', 'text', (column) => column.notNull())
    .addColumn('created_at_ms', 'integer', (column) => column.notNull())
    .addColumn('activated_at_ms', 'integer')
    .addColumn('summary', 'text')
    .addCheckConstraint('kernel_installation_one_row', sql`singleton = 1`)
    .addCheckConstraint('kernel_installation_state', sql`state in ('staged', 'active')`)
    .execute();

  await db.schema
    .createTable('kernel_actors')
    .addColumn('role', 'text', (column) => column.primaryKey())
    .addColumn('actor_id', 'text', (column) => column.notNull().unique())
    .addColumn('label', 'text', (column) => column.notNull())
    .addColumn('created_at_ms', 'integer', (column) => column.notNull())
    .execute();
}
