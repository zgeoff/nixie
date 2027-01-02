import type { Migration } from '@heynixie/kernel';

export const ACCOUNT_MIGRATION: Migration = {
  name: 'create-connections',
  up: async (db) => {
    await db.schema
      .createTable('models_connections')
      .addColumn('connection_id', 'text', (column) => column.primaryKey())
      .addColumn('provider', 'text', (column) => column.notNull())
      .addColumn('label_event_id', 'text', (column) => column.notNull())
      .addColumn('created_seq', 'integer', (column) => column.notNull())
      .addColumn('connected_seq', 'integer')
      .addColumn('ref', 'text', (column) => column.unique())
      .addColumn('revision', 'integer', (column) => column.notNull())
      .addColumn('retired', 'integer', (column) => column.notNull())
      .addColumn('action_id', 'text')
      .addColumn('account_event_id', 'text')
      .addColumn('last_day', 'text')
      .addColumn('fingerprint', 'text')
      .addColumn('refused_at_ms', 'integer')
      .execute();

    await db.schema
      .createTable('models_grants')
      .addColumn('grant_id', 'text', (column) => column.primaryKey())
      .addColumn('connection_id', 'text', (column) => column.notNull())
      .addColumn('purpose', 'text', (column) => column.notNull())
      .addColumn('event_id', 'text', (column) => column.notNull())
      .addColumn('action_id', 'text')
      .addColumn('imported_event_id', 'text')
      .addColumn('catalogue_event_id', 'text')
      .addColumn('catalogue_digest', 'text')
      .addColumn('stale', 'integer', (column) => column.notNull())
      .addUniqueConstraint('one_permission', ['connection_id', 'purpose'])
      .execute();

    await db.schema
      .createTable('models_imports')
      .addColumn('slot', 'text', (column) => column.primaryKey())
      .addColumn('connection_id', 'text')
      .addColumn('subject_id', 'text')
      .execute();

    await db.schema
      .createTable('models_attempts')
      .addColumn('connection_id', 'text', (column) => column.primaryKey())
      .addColumn('revision', 'integer', (column) => column.notNull())
      .addColumn('subject_id', 'text', (column) => column.notNull())
      .addColumn('event_id', 'text', (column) => column.notNull())
      .addColumn('state', 'text', (column) => column.notNull())
      .addColumn('action_id', 'text', (column) => column.notNull())
      .addColumn('every_ms', 'integer')
      .addColumn('ends_at_ms', 'integer')
      .execute();
  },
};
