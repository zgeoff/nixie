import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

const droppedCardColumns = ['frame_origins', 'currency', 'budget'] as const;

// The vault entries lose the card's limit, currency and payment frames, and the wallet loses its
// budgets. A purchase gains its status, what allowed it and where it came from, and its charge may
// be null. Each purchase keeps its row.
export const walletInsideLimitsMigration: Migration = {
  name: 'drop the card limits and record what allowed each purchase',
  up: async (tx) => {
    const present = await readQueryRows(
      sql`select name from pragma_table_info('vault_entries')`,
      tx,
      z.object({ name: z.string() }),
    );

    const names = new Set(present.map((column) => column.name));

    for (const column of droppedCardColumns) {
      if (names.has(column)) {
        await sql`alter table vault_entries drop column ${sql.raw(column)}`.execute(tx);
      }
    }

    await sql`drop table if exists wallet_budgets`.execute(tx);

    const purchaseColumns = await readQueryRows(
      sql`select name from pragma_table_info('wallet_purchases')`,
      tx,
      z.object({ name: z.string() }),
    );

    if (purchaseColumns.some((column) => column.name === 'status')) {
      return;
    }

    await sql`create table wallet_purchases_next (
      purchase text primary key,
      action_id text not null,
      attempt integer not null,
      record_sequence integer not null,
      recorded_at integer not null,
      amount_micros integer not null,
      currency text not null,
      page_total_micros integer,
      charged_micros integer,
      rate text,
      merchant text not null,
      status text not null,
      allowed_by_kind text not null,
      allowed_by_ref text,
      allowed_by_revision integer,
      origin_kind text,
      origin_task text,
      card text not null,
      repeats text,
      cancelled_at integer,
      updated_sequence integer not null
    ) strict`.execute(tx);

    await sql`insert into wallet_purchases_next
      select purchase, action_id, attempt, record_sequence, recorded_at, amount_micros, currency,
        page_total_micros, charged_micros, rate, merchant, 'paid',
        case when approval = 'lift' then 'lift' else 'approval' end,
        case when approval = 'lift' then null else approval end,
        null, null, null, card, repeats, cancelled_at, updated_sequence
      from wallet_purchases`.execute(tx);

    await sql`drop table wallet_purchases`.execute(tx);
    await sql`alter table wallet_purchases_next rename to wallet_purchases`.execute(tx);

    await sql`create index wallet_purchases_by_recorded
      on wallet_purchases (recorded_at, record_sequence)`.execute(tx);
  },
};
