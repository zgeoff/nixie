import type { Kysely } from 'kysely';

export async function createQuestionTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_questions')
    .addColumn('question_id', 'text', (column) => column.primaryKey())
    .addColumn('short_id', 'text', (column) => column.notNull().unique())
    .addColumn('action_id', 'text', (column) => column.notNull())
    .addColumn('reason', 'text', (column) => column.notNull())
    .addColumn('reason_json', 'text', (column) => column.notNull())
    .addColumn('send_id', 'text')
    .addColumn('choices_json', 'text', (column) => column.notNull())
    .addColumn('description_json', 'text')
    .addColumn('description_version', 'text')
    .addColumn('state', 'text', (column) => column.notNull())
    .addColumn('raised_at_ms', 'integer', (column) => column.notNull())
    .addColumn('expires_at_ms', 'integer')
    .addColumn('expiry_source', 'text')
    .addColumn('answered_by', 'text')
    .addColumn('answered_presence_json', 'text')
    .addColumn('choice', 'text')
    .addColumn('withdrawn_by_json', 'text')
    .addColumn('closed_at_ms', 'integer')
    .addColumn('raised_event_id', 'text', (column) => column.notNull())
    .addColumn('uses', 'text')
    .execute();

  await db.schema
    .createIndex('kernel_questions_open')
    .on('kernel_questions')
    .columns(['state', 'expires_at_ms'])
    .execute();

  await db.schema
    .createIndex('kernel_questions_action')
    .on('kernel_questions')
    .columns(['action_id'])
    .execute();
}

export async function addQuestionLater(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('kernel_questions').addColumn('deadline_ms', 'integer').execute();
  await db.schema.alterTable('kernel_questions').addColumn('later_until_ms', 'integer').execute();
  await db.schema.alterTable('kernel_questions').addColumn('later_event_id', 'text').execute();
}
