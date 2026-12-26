import type { Kysely } from 'kysely';

// The holds that were lifted, each under the event that lifted it.
export async function addPastHolds(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_past_holds')
    .addColumn('event_id', 'text', (column) => column.primaryKey())
    .addColumn('subject_type', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('since_ms', 'integer', (column) => column.notNull())
    .addColumn('until_ms', 'integer', (column) => column.notNull())
    .execute();

  await db.schema
    .createIndex('kernel_past_holds_subject')
    .on('kernel_past_holds')
    .columns(['subject_type', 'subject_id', 'until_ms'])
    .execute();
}

export async function addRestoredFrom(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_restored_from')
    .addColumn('copy_id', 'text', (column) => column.primaryKey())
    .execute();
}

// The projection's new version fills it at the next start.
export async function addRestoredTakenAt(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('kernel_restored_from')
    .addColumn('taken_at_ms', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();
}

// The projection's new version fills both at the next start.
export async function addPastRestores(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('kernel_past_holds').addColumn('copy_id', 'text').execute();
  await db.schema.alterTable('kernel_past_holds').addColumn('taken_at_ms', 'integer').execute();
}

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
    .createTable('kernel_held_answers')
    .addColumn('question_id', 'text', (column) => column.primaryKey())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .execute();
}
