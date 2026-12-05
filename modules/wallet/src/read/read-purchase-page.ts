import { readRecords } from '@heynixie/log/records';
import { purchaseItemSchema } from '../record/purchase-recorded-codec';
import type { WalletContext, WalletTables } from '../types';

export interface ListedPurchase {
  readonly purchase: string;
  readonly at: string;
  readonly merchant: string;
  readonly amountMicros: number;
  readonly currency: string;
  readonly chargedMicros: number;

  // '[forgotten]' once the user forgot the purchase's record
  readonly item: string;

  // 'lift', or 'owner' for a purchase that an approval let through
  readonly approval: 'lift' | 'owner';
  readonly repeats: 'monthly' | 'yearly' | null;
  readonly isCancelled: boolean;

  // the sequence of the purchase's record, which orders purchases made in the same millisecond
  readonly sequence: number;
}

export interface PurchasePage {
  readonly purchases: readonly ListedPurchase[];
  readonly next: string | null;
}

// The newest purchases first. `before` is the `next` of an earlier page.
export interface PurchaseQuery {
  readonly limit: number;

  // the `next` of an earlier page, or null for the newest purchases
  readonly before: string | null;
}

export async function readPurchasePage(
  context: WalletContext,
  query: PurchaseQuery,
): Promise<PurchasePage> {
  const cursor = query.before === null ? null : query.before.split(':');
  const recordedAt = Number(cursor?.[0]);
  const sequence = Number(cursor?.[1]);

  const rows = await context.log.writer.db
    .$extendTables<WalletTables>()
    .selectFrom('wallet_purchases')
    .selectAll()
    .$if(cursor !== null, (selected) =>
      selected.where((builder) =>
        builder.or([
          builder('recorded_at', '<', recordedAt),
          builder.and([
            builder('recorded_at', '=', recordedAt),
            builder('record_sequence', '<', sequence),
          ]),
        ]),
      ),
    )
    .orderBy('recorded_at', 'desc')
    .orderBy('record_sequence', 'desc')
    .limit(query.limit + 1)
    .execute();

  const shown = rows.slice(0, query.limit);

  const items = await readItems(context, shown);

  const purchases = shown.map((row) => toListedPurchase(row, items));
  const last = purchases.at(-1);

  return {
    purchases,
    next:
      rows.length > query.limit && last !== undefined
        ? `${String(Date.parse(last.at))}:${String(last.sequence)}`
        : null,
  };
}

// Each purchase that repeats and that the assistant has not cancelled, newest first
export async function readRepeatingPurchases(
  context: WalletContext,
): Promise<readonly ListedPurchase[]> {
  const rows = await context.log.writer.db
    .$extendTables<WalletTables>()
    .selectFrom('wallet_purchases')
    .selectAll()
    .where('repeats', 'is not', null)
    .where('cancelled_at', 'is', null)
    .orderBy('recorded_at', 'desc')
    .orderBy('record_sequence', 'desc')
    .execute();

  const items = await readItems(context, rows);

  return rows.map((row) => toListedPurchase(row, items));
}

// The item of each purchase by the sequence of its record. A purchase whose record was forgotten
// has none.
async function readItems(
  context: WalletContext,
  rows: readonly WalletTables['wallet_purchases'][],
): Promise<ReadonlyMap<number, string>> {
  const items = new Map<number, string>();

  if (rows.length === 0) {
    return items;
  }

  const records = await readRecords(context.log, {
    afterSequence: 0,
    sequences: rows.map((row) => row.record_sequence),
    limit: rows.length,
  });

  for (const entry of records) {
    const erasable = entry.record.erasable;

    if (erasable.status === 'readable') {
      items.set(entry.record.sequence, purchaseItemSchema.parse(erasable.fields).item);
    }
  }

  return items;
}

export const forgottenItem = '[forgotten]';

function toListedPurchase(
  row: WalletTables['wallet_purchases'],
  items: ReadonlyMap<number, string>,
): ListedPurchase {
  return {
    purchase: row.purchase,
    at: new Date(row.recorded_at).toISOString(),
    merchant: row.merchant,
    amountMicros: row.amount_micros,
    currency: row.currency,
    chargedMicros: row.charged_micros,
    item: items.get(row.record_sequence) ?? forgottenItem,
    approval: row.approval === 'lift' ? 'lift' : 'owner',
    repeats: row.repeats === 'monthly' || row.repeats === 'yearly' ? row.repeats : null,
    isCancelled: row.cancelled_at !== null,
    sequence: row.record_sequence,
  };
}
