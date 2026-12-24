import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { modelsSettings } from '../settings/models-settings.ts';

export const MODELS_MIGRATIONS: readonly Migration[] = [
  ...modelsSettings.migrations,
  { name: 'create-providers', up: createProvidersTable },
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
