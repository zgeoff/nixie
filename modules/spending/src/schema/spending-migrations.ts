import type { Migration } from '@heynixie/kernel';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { spendingSettings } from '../settings/spending-settings.ts';

export const SPENDING_MIGRATIONS: readonly Migration[] = [
  ...spendingSettings.migrations,
  { name: 'create-charges', up: createChargesTable },
  { name: 'create-requests', up: createRequestsTable },
  { name: 'create-rates', up: createRatesTable },
];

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
