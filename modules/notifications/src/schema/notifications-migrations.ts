import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { notificationsSettings } from '../settings/notifications-settings.ts';

export const NOTIFICATIONS_MIGRATIONS: readonly Migration[] = [
  ...notificationsSettings.migrations,
  { name: 'create-notifications', up: createTables },
];

// A browser's endpoint and keys stay sealed in the event that its row names, because whoever holds
// them can tell which browser is yours. A message's words stay sealed in the event its notice names.
async function createTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('notifications_keys')
    .addColumn('subject_id', 'text', (column) => column.primaryKey())
    .addColumn('key_ref', 'text', (column) => column.notNull())
    .addColumn('public_key', 'text', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createTable('notifications_browsers')
    .addColumn('browser_id', 'text', (column) => column.primaryKey())
    .addColumn('session_id', 'text', (column) => column.notNull().unique())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .addColumn('registrations', 'integer', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createTable('notifications_notices')
    .addColumn('notice_id', 'text', (column) => column.primaryKey())
    .addColumn('seq', 'integer', (column) => column.notNull().unique())
    .addColumn('kind', 'text', (column) =>
      column.notNull().check(sql`kind in ('count', 'ring', 'message')`),
    )
    .addColumn('level', 'text', (column) =>
      column.notNull().check(sql`level in ('silent', 'alert')`),
    )
    .addColumn('is_urgent', 'integer', (column) => column.notNull().check(sql`is_urgent in (0, 1)`))
    .addColumn('count', 'integer', (column) => column.notNull())
    .addColumn('told_count', 'integer')
    .addColumn('is_alert_held', 'integer', (column) => column.check(sql`is_alert_held in (0, 1)`))
    .addColumn('covers', 'text', (column) => column.notNull())
    .addColumn('link', 'text')
    .addColumn('ends_at_ms', 'integer')
    .addColumn('cause_type', 'text')
    .addColumn('cause_id', 'text')
    .addColumn('event_id', 'text')
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createTable('notifications_pushes')
    .addColumn('notice_id', 'text', (column) => column.notNull())
    .addColumn('browser_id', 'text', (column) => column.notNull())
    .addColumn('notice_seq', 'integer', (column) => column.notNull())
    .addColumn('state', 'text', (column) =>
      column
        .notNull()
        .check(
          sql`state in ('asked', 'sent', 'failed', 'held', 'nothing', 'gone', 'off', 'refused')`,
        ),
    )
    .addColumn('resume_id', 'text')
    .addColumn('tries_left', 'integer')
    .addPrimaryKeyConstraint('notifications_pushes_key', ['notice_id', 'browser_id'])
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createIndex('notifications_pushes_browser')
    .on('notifications_pushes')
    .columns(['browser_id', 'notice_seq'])
    .execute();

  await db.schema
    .createIndex('notifications_pushes_state')
    .on('notifications_pushes')
    .columns(['state'])
    .execute();
}
