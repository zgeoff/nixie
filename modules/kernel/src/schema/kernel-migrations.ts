import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import type { Migration } from '../core-tier/types.ts';
import {
  addPastHolds,
  addPastRestores,
  addRestoredFrom,
  addRestoredTakenAt,
  createHoldTables,
} from '../holds/create-hold-tables.ts';
import { createInstallationTables } from '../installation/create-installation-tables.ts';
import { createNoticeTables } from '../notices/create-notice-tables.ts';
import { createQuestionTables } from '../questions/create-question-tables.ts';
import { createReachTables } from '../reach/create-reach-tables.ts';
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
  { name: 'add-past-holds', up: addPastHolds },
  { name: 'add-question-asked-at', up: addQuestionAskedAt },
  { name: 'add-send-retry', up: addSendRetry },
  { name: 'add-restored-from', up: addRestoredFrom },
  { name: 'add-send-ends', up: addSendEnds },
  { name: 'add-send-asked-midway', up: addSendAskedMidway },
  { name: 'add-send-last-seq', up: addSendLastSeq },
  { name: 'create-reach-rulings', up: createReachTables },
  { name: 'add-action-reach-and-credits', up: addActionReachAndCredits },
  { name: 'add-restored-taken-at', up: addRestoredTakenAt },
  { name: 'add-private-openings', up: addPrivateOpenings },
  { name: 'add-question-answered-from', up: addQuestionAnsweredFrom },
  { name: 'add-past-restores', up: addPastRestores },
  { name: 'drop-private-words', up: dropPrivateWords },
  {
    name: 'index-sends-by-action',
    up: async (db) => {
      await db.schema
        .createIndex('kernel_sends_action')
        .on('kernel_sends')
        .column('action_id')
        .execute();
    },
  },
  {
    name: 'drop-send-unknown-reason',
    up: async (db) => {
      await db.schema.alterTable('kernel_sends').dropColumn('unknown_reason').execute();
    },
  },
  {
    name: 'drop-credits',
    up: async (db) => {
      await db.schema.dropTable('kernel_credits').execute();
    },
  },
  {
    name: 'drop-notice-sources',
    up: async (db) => {
      await db.schema.alterTable('kernel_notices').dropColumn('last_reason').execute();
      await db.schema.alterTable('kernel_notices').dropColumn('queued_event_id').execute();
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
    .addColumn('is_summary_private', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('holds_result', 'integer', (column) => column.notNull().defaultTo(0))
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

  await createHoldTables(db);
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

// Activity can list results by the subjects they came from.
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

// The projection's new version fills it for every question at the next start.
async function addQuestionAskedAt(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('kernel_questions')
    .addColumn('asked_at_ms', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();
}

// The projection's new version fills each column for every send at the next start.
async function addSendRetry(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('kernel_sends').addColumn('retry', 'text').execute();

  await db.schema
    .alterTable('kernel_sends')
    .addColumn('found_missing', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();
}

async function addSendEnds(db: Kysely<unknown>): Promise<void> {
  const counts = ['may_have_gone', 'refused_keys', 'is_restored', 'failed_looks'];
  const texts = ['send_key', 'brought_by', 'unknown_reason', 'found_digest'];

  for (const column of ['refused_count', 'found_missing']) {
    await db.schema.alterTable('kernel_sends').dropColumn(column).execute();
  }

  for (const column of counts) {
    await db.schema
      .alterTable('kernel_sends')
      .addColumn(column, 'integer', (added) => added.notNull().defaultTo(0))
      .execute();
  }

  for (const column of texts) {
    await db.schema.alterTable('kernel_sends').addColumn(column, 'text').execute();
  }

  await db.schema
    .alterTable('kernel_sends')
    .addColumn('when_unknown', 'text', (added) => added.notNull().defaultTo('ask'))
    .execute();

  await db.schema
    .createIndex('kernel_sends_found')
    .on('kernel_sends')
    .column('found_digest')
    .where(sql.ref('found_digest'), 'is not', null)
    .execute();
}

// The projection's new version fills it for every send at the next start.
async function addSendAskedMidway(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('kernel_sends').addColumn('asked_midway_at_ms', 'integer').execute();
}

// The projection's new version fills it for every send at the next start.
async function addSendLastSeq(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('kernel_sends')
    .addColumn('last_seq', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();
}

// The projection's new version fills each for every action at the next start.
async function addActionReachAndCredits(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('kernel_actions').addColumn('reach_event_id', 'text').execute();

  await db.schema
    .alterTable('kernel_actions')
    .addColumn('started_seq', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();

  // Finds what hasn't ended without reading every action.
  await db.schema.createIndex('kernel_actions_open').on('kernel_actions').column('state').execute();

  await db.schema
    .createTable('kernel_credits')
    .addColumn('subject_type', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('last_at_ms', 'integer', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_credits_key', ['subject_type', 'subject_id'])
    .execute();
}

// The projection's new version fills them for every action at the next start.
async function addPrivateOpenings(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('kernel_actions')
    .addColumn('private_opened_at_ms', 'integer')
    .execute();

  await db.schema
    .alterTable('kernel_actions')
    .addColumn('has_private_line', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();

  await db.schema
    .createTable('kernel_private_subjects')
    .addColumn('action_id', 'text', (column) => column.notNull())
    .addColumn('subject_type', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addPrimaryKeyConstraint('kernel_private_subjects_key', [
      'subject_type',
      'subject_id',
      'action_id',
    ])
    .execute();
}

// The projection's new version fills it for every question at the next start.
async function addQuestionAnsweredFrom(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('kernel_questions').addColumn('answered_from', 'text').execute();
}

async function dropPrivateWords(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('kernel_private_subjects').execute();

  for (const column of ['is_summary_private', 'has_private_line', 'private_opened_at_ms']) {
    await db.schema.alterTable('kernel_actions').dropColumn(column).execute();
  }
}
