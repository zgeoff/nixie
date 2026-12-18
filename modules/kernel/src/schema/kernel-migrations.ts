import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import type { Migration } from '../core-tier/types.ts';
import { createHoldTables } from '../holds/create-hold-tables.ts';
import { createInstallationTables } from '../installation/create-installation-tables.ts';
import { createNoticeTables } from '../notices/create-notice-tables.ts';
import { addQuestionLater, createQuestionTables } from '../questions/create-question-tables.ts';
import { createSendTables } from '../sends/create-send-tables.ts';

export const KERNEL_MIGRATIONS: readonly Migration[] = [
  { name: 'create-actions', up: createActionTables },
  { name: 'create-questions', up: createQuestionTables },
  { name: 'create-sends', up: createSendTables },
  { name: 'create-notices', up: createNoticeTables },
  { name: 'add-action-routine', up: addActionRoutine },
  { name: 'add-action-settled-seq', up: addActionSettledSeq },
  { name: 'add-action-sources', up: addActionSources },
  { name: 'create-installation', up: createInstallationTables },
  { name: 'add-action-input-event', up: addActionInputEvent },
  { name: 'drop-question-description', up: dropQuestionDescription },
  { name: 'create-holds', up: createHoldTables },
  { name: 'add-action-account', up: addActionAccount },
  { name: 'add-question-later', up: addQuestionLater },
];

async function createActionTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_actions')
    .addColumn('action_id', 'text', (column) => column.primaryKey())
    .addColumn('short_id', 'text', (column) => column.notNull().unique())
    .addColumn('operation', 'text', (column) => column.notNull())
    .addColumn('actor_id', 'text', (column) => column.notNull())
    .addColumn('cause', 'text', (column) => column.notNull())
    .addColumn('input_digest', 'text', (column) => column.notNull())
    .addColumn('asked_at_ms', 'integer', (column) => column.notNull())
    .addColumn('state', 'text', (column) => column.notNull())
    .addColumn('tool_use_id', 'text')
    .addColumn('journal_operation', 'text')
    .addColumn('journal_count', 'integer')
    .addColumn('started_event_id', 'text', (column) => column.notNull())
    .addColumn('settled_event_id', 'text')
    .addColumn('settled_at_ms', 'integer')
    .addCheckConstraint(
      'kernel_actions_journal_key_whole',
      sql`(tool_use_id is null) = (journal_operation is null) and (tool_use_id is null) = (journal_count is null)`,
    )
    .execute();

  await db.schema
    .createIndex('kernel_actions_journal_key')
    .unique()
    .on('kernel_actions')
    .columns(['tool_use_id', 'journal_operation', 'journal_count'])
    .where(sql.ref('tool_use_id'), 'is not', null)
    .execute();

  await db.schema
    .createTable('kernel_rulings')
    .addColumn('action_id', 'text', (column) => column.notNull())
    .addColumn('position', 'integer', (column) => column.notNull())
    .addColumn('check', 'text', (column) => column.notNull())
    .addColumn('phase', 'text', (column) => column.notNull())
    .addColumn('ruling', 'text', (column) => column.notNull())
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_rulings_key', ['action_id', 'position'])
    .execute();

  await db.schema
    .createTable('kernel_action_reads')
    .addColumn('action_id', 'text', (column) => column.notNull())
    .addColumn('subject_type', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_action_reads_key', ['action_id', 'subject_type', 'subject_id'])
    .execute();

  await db.schema
    .createIndex('kernel_action_reads_subject')
    .on('kernel_action_reads')
    .columns(['subject_type', 'subject_id'])
    .execute();

  await db.schema
    .createTable('kernel_stopped_causes')
    .addColumn('cause_type', 'text', (column) => column.notNull())
    .addColumn('cause_id', 'text', (column) => column.notNull())
    .addColumn('stopped_at_ms', 'integer', (column) => column.notNull())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_stopped_causes_key', ['cause_type', 'cause_id'])
    .execute();

  await db.schema
    .createTable('kernel_journal_values')
    .addColumn('tool_use_id', 'text', (column) => column.notNull())
    .addColumn('kind', 'text', (column) => column.notNull())
    .addColumn('count', 'integer', (column) => column.notNull())
    .addColumn('digest', 'text')
    .addColumn('value', 'text')
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_journal_values_key', ['tool_use_id', 'kind', 'count'])
    .execute();
}

async function addActionRoutine(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('kernel_actions')
    .addColumn('routine', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();
}

async function addActionSettledSeq(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('kernel_actions').addColumn('settled_seq', 'integer').execute();

  await db.schema
    .createIndex('kernel_actions_settled_seq')
    .on('kernel_actions')
    .column('settled_seq')
    .execute();
}

// The subjects each result came from, so a forget can find the results it must erase.
async function addActionSources(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('kernel_action_sources')
    .addColumn('action_id', 'text', (column) => column.notNull())
    .addColumn('subject_type', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_action_sources_key', [
      'action_id',
      'subject_type',
      'subject_id',
    ])
    .execute();

  await db.schema
    .createIndex('kernel_action_sources_subject')
    .on('kernel_action_sources')
    .columns(['subject_type', 'subject_id'])
    .execute();
}

async function addActionInputEvent(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('kernel_actions').addColumn('input_event_id', 'text').execute();
}

// A question's description stays sealed in the event that raised it, so no table copies it.
async function dropQuestionDescription(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('kernel_questions').dropColumn('description_json').execute();
}

// What an action did in its feature's words stays sealed in its event. Its causes get rows, so
// activity can list the actions of one task.
async function addActionAccount(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('kernel_actions').addColumn('described_event_id', 'text').execute();

  await db.schema
    .alterTable('kernel_actions')
    .addColumn('is_account_private', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();

  await db.schema
    .createTable('kernel_action_causes')
    .addColumn('action_id', 'text', (column) => column.notNull())
    .addColumn('subject_type', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_action_causes_key', [
      'action_id',
      'subject_type',
      'subject_id',
    ])
    .execute();

  await db.schema
    .createIndex('kernel_action_causes_subject')
    .on('kernel_action_causes')
    .columns(['subject_type', 'subject_id'])
    .execute();
}
