import type { Migration } from '@heynixie/kernel';

export const PENDING_SIGN_INS_MIGRATION: Migration = {
  name: 'create-pending-sign-ins',
  up: async (db) => {
    await db.schema
      .createTable('secrets_pending_sign_ins')
      .addColumn('sign_in_id', 'text', (column) => column.primaryKey())
      .addColumn('event_id', 'text', (column) => column.notNull())
      .addColumn('holder', 'text', (column) => column.notNull())
      .addColumn('session_id', 'text', (column) => column.notNull())
      .addColumn('state_digest', 'text', (column) => column.notNull().unique())
      .addColumn('expires_at_ms', 'integer', (column) => column.notNull())
      .addColumn('may_have_left', 'integer', (column) => column.notNull())
      .execute();

    await db.schema
      .createTable('secrets_failing_sign_ins')
      .addColumn('ref', 'text', (column) => column.primaryKey())
      .execute();
  },
};
