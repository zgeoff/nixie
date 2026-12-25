import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { modelsSettings } from '../settings/models-settings.ts';

export const MODELS_MIGRATIONS: readonly Migration[] = [
  ...modelsSettings.migrations,
  { name: 'create-providers', up: createProvidersTable },
  { name: 'create-sign-ins', up: createSignInsTable },
  { name: 'create-copies', up: createCopiesTable },
  { name: 'add-provider-cap', up: addProviderCap },
];

// One row for each provider that was ever connected or refused a key. The credential itself is
// sealed in the secrets service.
async function createProvidersTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('models_providers')
    .addColumn('provider', 'text', (column) => column.primaryKey())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('is_connected', 'integer', (column) =>
      column.notNull().check(sql`is_connected in (0, 1)`),
    )
    .addColumn('connected_seq', 'integer')
    .addColumn('action_id', 'text')
    .addColumn('connected_by', 'text', (column) =>
      column.check(sql`connected_by in ('you', 'deployment')`),
    )
    .addColumn('last_day', 'text')
    .addColumn('origin', 'text')
    .addColumn('fingerprint', 'text')
    .addColumn('refused_at_ms', 'integer')
    .addColumn('taken_digest', 'text')
    .modifyEnd(sql`strict`)
    .execute();
}

// The code, its handle and the account stay sealed in the events that the rows name.
async function createSignInsTable(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('models_providers').addColumn('account_event_id', 'text').execute();
  await db.schema.alterTable('models_providers').addColumn('connected_at_ms', 'integer').execute();

  await db.schema
    .createTable('models_sign_ins')
    .addColumn('provider', 'text', (column) => column.primaryKey())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('action_id', 'text', (column) => column.notNull())
    .addColumn('state', 'text', (column) =>
      column.notNull().check(sql`state in ('asked', 'waiting', 'failed')`),
    )
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addColumn('every_ms', 'integer')
    .addColumn('ends_at_ms', 'integer')
    .modifyEnd(sql`strict`)
    .execute();
}

// One row for each copy of a request whose bytes nixie holds or has still to remove.
async function createCopiesTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('models_copies')
    .addColumn('request_id', 'text', (column) => column.primaryKey())
    .addColumn('state', 'text', (column) =>
      column.notNull().check(sql`state in ('staged', 'kept', 'dropped')`),
    )
    .addColumn('thread_id', 'text')
    .addColumn('bytes', 'integer')
    .addColumn('event_id', 'text')
    .addColumn('kept_at_ms', 'integer')
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createIndex('models_copies_thread')
    .on('models_copies')
    .columns(['thread_id', 'kept_at_ms'])
    .execute();
}

// The model whose requests a provider refuses for no credit or a plan that is used up.
async function addProviderCap(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('models_providers').addColumn('capped_at_ms', 'integer').execute();
  await db.schema.alterTable('models_providers').addColumn('capped_model', 'text').execute();

  await db.schema
    .alterTable('models_providers')
    .addColumn('capped_by', 'text', (column) =>
      column.check(sql`capped_by in ('billing', 'quota')`),
    )
    .execute();
}
