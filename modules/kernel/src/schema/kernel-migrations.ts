import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import type { Migration } from '../core-tier/types.ts';
import { createHoldTables } from '../holds/create-hold-tables.ts';
import { createInstallationTables } from '../installation/create-installation-tables.ts';
import { createNoticeTables } from '../notices/create-notice-tables.ts';
import { createQuestionTables } from '../questions/create-question-tables.ts';
import { createReachTables } from '../reach/create-reach-tables.ts';
import { createSendTables } from '../sends/create-send-tables.ts';

export const KERNEL_MIGRATIONS: readonly Migration[] = [
  {
    name: 'create-kernel',
    up: async (db) => {
      await createActionTables(db);
      await createHoldTables(db);
      await createQuestionTables(db);
      await createSendTables(db);
      await createNoticeTables(db);
      await createInstallationTables(db);
      await createReachTables(db);
    },
  },
  {
    name: 'add-action-work',
    up: async (db) => {
      await db.schema.alterTable('kernel_actions').addColumn('work', 'text').execute();
    },
  },
  {
    name: 'drop-installation-times',
    up: async (db) => {
      await sql`ALTER TABLE kernel_installation DROP COLUMN summary`.execute(db);
      await sql`ALTER TABLE kernel_installation DROP COLUMN created_at_ms`.execute(db);
      await sql`ALTER TABLE kernel_installation DROP COLUMN activated_at_ms`.execute(db);
      await sql`ALTER TABLE kernel_actors DROP COLUMN created_at_ms`.execute(db);
    },
  },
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
    .addColumn('once_key', 'text')
    .addColumn('started_event_id', 'text', (column) => column.notNull())
    .addColumn('settled_event_id', 'text')
    .addColumn('settled_at_ms', 'integer')
    .addColumn('described_event_id', 'text')
    .addColumn('holds_result', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('routine', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('settled_seq', 'integer')
    .addColumn('input_event_id', 'text')
    .addColumn('reach_event_id', 'text')
    .addColumn('started_seq', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();

  await db.schema
    .createIndex('kernel_actions_held_results')
    .on('kernel_actions')
    .column('settled_at_ms')
    .where(sql.ref('holds_result'), '=', 1)
    .execute();

  await db.schema
    .createIndex('kernel_actions_once_key')
    .unique()
    .on('kernel_actions')
    .columns(['operation', 'once_key'])
    .where(sql.ref('once_key'), 'is not', null)
    .execute();

  await db.schema
    .createIndex('kernel_actions_settled_seq')
    .on('kernel_actions')
    .column('settled_seq')
    .execute();

  // Finds what hasn't ended without reading every action.
  await db.schema.createIndex('kernel_actions_open').on('kernel_actions').column('state').execute();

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

  // An action's causes get rows, so activity can list the actions done for one thing.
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

  await db.schema
    .createTable('kernel_stopped_causes')
    .addColumn('cause_type', 'text', (column) => column.notNull())
    .addColumn('cause_id', 'text', (column) => column.notNull())
    .addColumn('stopped_at_ms', 'integer', (column) => column.notNull())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_stopped_causes_key', ['cause_type', 'cause_id'])
    .execute();

  // Activity can list results by the subjects they came from.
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
