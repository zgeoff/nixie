import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export const DEVICE_MIGRATIONS: readonly Migration[] = [
  { name: 'create-sessions', up: createDeviceTables },
  { name: 'add-session-kinds', up: addSessionKinds },
  { name: 'add-passkeys', up: addPasskeys },
  { name: 'add-locks', up: addLocks },
];

async function createDeviceTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('devices_sessions')
    .addColumn('session_id', 'text', (column) => column.primaryKey())
    .addColumn('code_id', 'text', (column) => column.notNull())
    .addColumn('enrolled_event_id', 'text', (column) => column.notNull())
    .addColumn('token_digest', 'text', (column) => column.notNull().unique())
    .addColumn('created_at_ms', 'integer', (column) => column.notNull())
    .addColumn('last_used_at_ms', 'integer', (column) => column.notNull())
    .addColumn('revoked_at_ms', 'integer')
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createTable('devices_codes')
    .addColumn('code_id', 'text', (column) => column.primaryKey())
    .addColumn('code_digest', 'text', (column) => column.notNull().unique())
    .addColumn('issued_by', 'text')
    .addColumn('expires_at_ms', 'integer', (column) => column.notNull())
    .addColumn('used_by', 'text')
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createTable('devices_actions')
    .addColumn('action_digest', 'text', (column) => column.primaryKey())
    .addColumn('procedure', 'text', (column) =>
      column.notNull().check(sql`procedure in ('issue-code', 'enrol', 'revoke')`),
    )
    .addColumn('input_key', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}

async function addSessionKinds(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('devices_sessions').addColumn('session_kind', 'text').execute();
  await db.schema.alterTable('devices_sessions').addColumn('issued_on', 'text').execute();
  await db.schema.alterTable('devices_sessions').addColumn('renamed_event_id', 'text').execute();
  await db.schema.alterTable('devices_codes').addColumn('session_kind', 'text').execute();
  await db.schema.alterTable('devices_codes').addColumn('issued_on', 'text').execute();
  await db.schema.alterTable('devices_codes').addColumn('ended_at_ms', 'integer').execute();

  await db.schema
    .createTable('devices_refusals')
    .addColumn('subject_id', 'text', (column) => column.primaryKey())
    .addColumn('refused_at_ms', 'integer', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}

async function addPasskeys(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('devices_codes').addColumn('passkey_id', 'text').execute();

  await db.schema
    .createTable('devices_passkeys')
    .addColumn('passkey_id', 'text', (column) => column.primaryKey())
    .addColumn('credential_id', 'text', (column) => column.notNull().unique())
    .addColumn('public_key', 'text', (column) => column.notNull())
    .addColumn('counter', 'integer', (column) => column.notNull())
    .addColumn('origin', 'text', (column) => column.notNull())
    .addColumn('is_synced', 'integer', (column) => column.notNull())
    .addColumn('allowed_by', 'text', (column) =>
      column.notNull().check(sql`allowed_by in ('host-code', 'passkey')`),
    )
    .addColumn('action_digest', 'text', (column) => column.notNull().unique())
    .addColumn('added_event_id', 'text', (column) => column.notNull())
    .addColumn('added_at_ms', 'integer', (column) => column.notNull())
    .addColumn('last_used_at_ms', 'integer')
    .addColumn('ended_at_ms', 'integer')
    .addColumn('ended_by', 'text')
    .modifyEnd(sql`strict`)
    .execute();
}

async function addLocks(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('devices_sessions')
    .addColumn('lock_number', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();

  await db.schema.alterTable('devices_sessions').addColumn('locked_at_ms', 'integer').execute();

  await db.schema
    .alterTable('devices_sessions')
    .addColumn('auto_lock_minutes', 'integer')
    .execute();

  await db.schema
    .alterTable('devices_sessions')
    .addColumn('last_input_at_ms', 'integer', (column) => column.notNull().defaultTo(0))
    .execute();
}
