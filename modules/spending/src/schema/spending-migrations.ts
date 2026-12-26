import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';

export const SPENDING_MIGRATIONS: readonly Migration[] = [
  { name: 'create-settings-settings', up: createSettingsTables },
  { name: 'create-charges', up: createChargesTable },
  { name: 'create-requests', up: createRequestsTable },
  { name: 'create-rates', up: createRatesTable },
  { name: 'drop-settings', up: dropSettingsTables },
  { name: 'create-charges-of-unknown-price', up: createChargesOfUnknownPrice },
];

async function createSettingsTables(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('spending_settings_values')
    .addColumn('key', 'text', (column) => column.primaryKey())
    .addColumn('seq', 'integer', (column) => column.notNull())
    .addColumn('event_id', 'text', (column) => column.notNull())
    .execute();

  await db.schema
    .createTable('spending_settings_audit')
    .addColumn('event_id', 'text', (column) => column.primaryKey())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('version', 'integer', (column) => column.notNull().unique())
    .addColumn('keys_json', 'text', (column) => column.notNull())
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .addColumn('actor_id', 'text', (column) => column.notNull())
    .execute();
}

// One row for each key that a paid tool charged, on the date of its last charge.
async function createChargesTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('spending_charges')
    .addColumn('tool', 'text', (column) => column.notNull())
    .addColumn('key', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('seq', 'integer', (column) => column.notNull())
    .addColumn('date', 'text', (column) => column.notNull())
    .addColumn('micros', 'integer', (column) => column.notNull().check(sql`micros > 0`))
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .addColumn('is_credited', 'integer', (column) =>
      column.notNull().check(sql`is_credited in (0, 1)`),
    )
    .addPrimaryKeyConstraint('spending_charges_key', ['tool', 'key'])
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createIndex('spending_charges_date')
    .on('spending_charges')
    .columns(['tool', 'date'])
    .execute();
}

// What each model cost on each date.
async function createRequestsTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('spending_requests')
    .addColumn('date', 'text', (column) => column.notNull())
    .addColumn('provider', 'text', (column) => column.notNull())
    .addColumn('model', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('micros', 'integer', (column) => column.notNull().check(sql`micros >= 0`))
    .addColumn('unpriced', 'integer', (column) => column.notNull().check(sql`unpriced >= 0`))
    .addPrimaryKeyConstraint('spending_requests_key', ['date', 'provider', 'model'])
    .modifyEnd(sql`strict`)
    .execute();
}

// The last rate of each currency that figures were shown in.
async function createRatesTable(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('spending_rates')
    .addColumn('currency', 'text', (column) => column.primaryKey().notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('dollars', 'text', (column) => column.notNull())
    .addColumn('date', 'text', (column) => column.notNull())
    .modifyEnd(sql`strict`)
    .execute();
}

async function dropSettingsTables(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('spending_settings_values').execute();
  await db.schema.dropTable('spending_settings_audit').execute();
}

// micros is null for an unknown price. SQLite can't loosen a column, and the projection fills the
// table again from the log.
async function createChargesOfUnknownPrice(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('spending_charges').execute();

  await db.schema
    .createTable('spending_charges')
    .addColumn('tool', 'text', (column) => column.notNull())
    .addColumn('key', 'text', (column) => column.notNull())
    .addColumn('subject_id', 'text', (column) => column.notNull())
    .addColumn('seq', 'integer', (column) => column.notNull())
    .addColumn('date', 'text', (column) => column.notNull())
    .addColumn('micros', 'integer', (column) => column.check(sql`micros >= 0`))
    .addColumn('at_ms', 'integer', (column) => column.notNull())
    .addColumn('is_credited', 'integer', (column) =>
      column.notNull().check(sql`is_credited in (0, 1)`),
    )
    .addPrimaryKeyConstraint('spending_charges_key', ['tool', 'key'])
    .modifyEnd(sql`strict`)
    .execute();

  await db.schema
    .createIndex('spending_charges_date')
    .on('spending_charges')
    .columns(['tool', 'date'])
    .execute();
}
