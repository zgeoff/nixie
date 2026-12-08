import { readRecords } from '@heynixie/log/records';
import type { AllowedBy, PurchaseOrigin } from '../record/allowed-by-schema';
import { purchaseItemSchema } from '../record/purchase-recorded-codec';
import type { WalletContext, WalletTables } from '../types';

export interface ListedPurchase {
  readonly purchase: string;
  readonly at: string;
  readonly merchant: string;
  readonly amountMicros: number;
  readonly currency: string;

  // the total the guest read, in the page's currency, or null when it found none
  readonly pageTotalMicros: number | null;

  // USD micros, or null when no exchange rate was known
  readonly chargedMicros: number | null;
  readonly status: 'paid' | 'unconfirmed' | 'not_charged';

  // '[forgotten]' once the user forgot the purchase's record
  readonly item: string;

  // the fingerprint of the card that paid
  readonly card: string;
  readonly allowedBy: AllowedBy;
  readonly origin: PurchaseOrigin | null;
  readonly repeats: 'monthly' | 'yearly' | null;
  readonly isCancelled: boolean;

  // the sequence of the purchase's record, which orders purchases made in the same millisecond
  readonly sequence: number;
}

export interface PurchasePage {
  readonly purchases: readonly ListedPurchase[];

  // the short ID of the last purchase of this page, or null when no older purchase is left
  readonly next: string | null;
}

export interface PurchaseQuery {
  readonly limit: number;

  // the `next` of an earlier page, or null for the newest purchases
  readonly before: string | null;
}

export async function readPurchasePage(
  context: WalletContext,
  query: PurchaseQuery,
): Promise<PurchasePage> {
  const db = context.log.writer.db.$extendTables<WalletTables>();

  const cursor =
    query.before === null
      ? undefined
      : await db
          .selectFrom('wallet_purchases')
          .select(['recorded_at', 'record_sequence'])
          .where('purchase', '=', query.before)
          .executeTakeFirst();

  const rows = await db
    .selectFrom('wallet_purchases')
    .selectAll()
    .$if(cursor !== undefined, (selected) =>
      selected.where((builder) =>
        builder.or([
          builder('recorded_at', '<', cursor?.recorded_at ?? 0),
          builder.and([
            builder('recorded_at', '=', cursor?.recorded_at ?? 0),
            builder('record_sequence', '<', cursor?.record_sequence ?? 0),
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
    next: rows.length > query.limit && last !== undefined ? last.purchase : null,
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
    .where('status', '!=', 'not_charged')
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

const forgottenItem = '[forgotten]';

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
    pageTotalMicros: row.page_total_micros,
    chargedMicros: row.charged_micros,
    status: toStatus(row.status),
    item: items.get(row.record_sequence) ?? forgottenItem,
    card: row.card,
    allowedBy: toAllowedBy(row),
    origin: toOrigin(row),
    repeats: row.repeats === 'monthly' || row.repeats === 'yearly' ? row.repeats : null,
    isCancelled: row.cancelled_at !== null,
    sequence: row.record_sequence,
  };
}

function toStatus(status: string): ListedPurchase['status'] {
  return status === 'unconfirmed' || status === 'not_charged' ? status : 'paid';
}

function toAllowedBy(row: WalletTables['wallet_purchases']): AllowedBy {
  if (row.allowed_by_kind === 'rule') {
    return { kind: 'rule', rule: row.allowed_by_ref ?? '', revision: row.allowed_by_revision ?? 0 };
  }

  return row.allowed_by_kind === 'approval'
    ? { kind: 'approval', approval: row.allowed_by_ref ?? '' }
    : { kind: 'lift' };
}

function toOrigin(row: WalletTables['wallet_purchases']): PurchaseOrigin | null {
  if (row.origin_kind === 'task') {
    return { kind: 'task', task: row.origin_task ?? '' };
  }

  return row.origin_kind === 'conversation' ? { kind: 'conversation' } : null;
}
