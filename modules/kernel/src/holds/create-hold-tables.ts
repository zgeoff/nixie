import type { Kysely } from 'kysely';

export async function createHoldTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_holds')
    .addColumn('subject_type', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('reason', 'text', (column) => column.notNull())
    .addColumn('since_ms', 'integer', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_holds_key', ['subject_type', 'subject_id', 'reason'])
    .execute();

  await db.schema
    .createTable('kernel_let_through')
    .addColumn('subject_type', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_let_through_key', ['subject_type', 'subject_id'])
    .execute();

  await db.schema
    .createTable('kernel_kept_answers')
    .addColumn('question_id', 'text', (column) => column.primaryKey())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .execute();

  await db.schema.alterTable('kernel_sends').addColumn('uses', 'text').execute();
}
