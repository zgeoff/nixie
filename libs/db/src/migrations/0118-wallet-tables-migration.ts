import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

const cardColumns = [
  ['fingerprint', 'text'],
  ['frame_origins', "text not null default '[]'"],
  ['currency', 'text'],
  ['budget', 'text'],
] as const;

// The wallet's tables and the columns that a card entry adds to the vault's entries. A card's
// budget limit and the purchases are projections of the wallet's records. The purchase's item sits
// in the record's erasable text, so no column holds it.
export const walletTablesMigration: Migration = {
  name: 'create the tables of the wallet and add the card columns to the vault entries',
  up: async (tx) => {
    const present = await readQueryRows(
      sql`select name from pragma_table_info('vault_entries')`,
      tx,
      z.object({ name: z.string() }),
    );

    const names = new Set(present.map((column) => column.name));

    for (const [name, definition] of cardColumns) {
      if (!names.has(name)) {
        await sql`alter table vault_entries add column ${sql.raw(name)} ${sql.raw(definition)}`.execute(
          tx,
        );
      }
    }

    await sql`create table if not exists wallet_budgets (
      budget_id text primary key,
      account text not null unique,
      limit_micros integer not null,
      updated_sequence integer not null
    ) strict`.execute(tx);

    await sql`create table if not exists wallet_purchases (
      purchase text primary key,
      action_id text not null,
      attempt integer not null,
      record_sequence integer not null,
      recorded_at integer not null,
      amount_micros integer not null,
      currency text not null,
      page_total_micros integer,
      charged_micros integer not null,
      rate text,
      merchant text not null,
      approval text not null,
      card text not null,
      repeats text,
      cancelled_at integer,
      updated_sequence integer not null
    ) strict`.execute(tx);

    await sql`create index if not exists wallet_purchases_by_recorded
      on wallet_purchases (recorded_at, record_sequence)`.execute(tx);
  },
};
