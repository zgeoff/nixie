import type { Migration } from '@heynixie/kernel';

export const SIGN_INS_MIGRATION: Migration = {
  name: 'create-sign-ins',
  up: async (db) => {
    await db.schema
      .createTable('secrets_sign_ins')
      .addColumn('ref', 'text', (column) => column.primaryKey())
      .addColumn('action_id', 'text', (column) => column.notNull())
      .execute();
  },
};
