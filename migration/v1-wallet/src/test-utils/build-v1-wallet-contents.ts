import { buildV1Record } from '@heynixie/v1-import/test-utils';

type V1Record = ReturnType<typeof buildV1Record>;

export interface V1PurchaseFixture {
  readonly purchase: string;
  readonly item: string;
  readonly merchant: string;
  readonly atMs: number;

  // the fingerprint of the card that paid
  readonly card: string;
  readonly amountMicros?: number;
  readonly currency?: string;
  readonly pageTotalMicros?: number | null;
  readonly chargedMicros?: number | null;
  readonly rate?: string | null;
  readonly status?: 'not_charged' | 'paid' | 'unconfirmed';
  readonly allowedBy?: 'approval' | 'lift' | 'rule';

  // conversation by default, or null for a purchase whose origin v1 didn't keep
  readonly task?: string | null;
  readonly repeats?: 'monthly' | 'yearly' | null;
  readonly cancelledAtMs?: number | null;
}

export interface V1WalletContents {
  // The record of each purchase, whose sealed part holds what was bought, and the key that seals it.
  readonly sealed: readonly {
    readonly record: V1Record;
    readonly keyID: string;
    readonly content: string;
  }[];

  // The records with nothing sealed, such as a mark that a purchase was never charged.
  readonly records: readonly V1Record[];
  readonly extraSQL: readonly string[];
}

const ACTIONS_TABLE = `create table if not exists actions (
  action_id text primary key, status text not null, call_sequence integer,
  queued_sequence integer not null, outcome_sequence integer) strict`;

const PURCHASES_TABLE = `create table wallet_purchases (
  purchase text primary key, action_id text not null, attempt integer not null,
  record_sequence integer not null, recorded_at integer not null, amount_micros integer not null,
  currency text not null, page_total_micros integer, charged_micros integer, rate text,
  merchant text not null, status text not null, allowed_by_kind text not null, allowed_by_ref text,
  allowed_by_revision integer, origin_kind text, origin_task text, card text not null, repeats text,
  cancelled_at integer, updated_sequence integer not null) strict`;

// The records and the tables of a v1 wallet, whose records take every other sequence from the first.
export function buildV1WalletContents(
  purchases: readonly V1PurchaseFixture[],
  fromSequence: number,
): V1WalletContents {
  const placed = purchases.map((purchase, index) => ({
    purchase,
    sequence: fromSequence + index * 2,
  }));

  return {
    sealed: placed.map((one) => ({
      record: buildV1Record({
        sequence: one.sequence,
        recordedAtMs: one.purchase.atMs,
        kind: 'purchase.recorded',
        payload: JSON.stringify({ purchase: one.purchase.purchase }),
      }),
      keyID: `c0de0000-0000-4000-8000-${String(one.sequence).padStart(12, '0')}`,
      content: JSON.stringify({ item: one.purchase.item }),
    })),
    records: placed.flatMap((one) =>
      one.purchase.status === 'not_charged'
        ? [
            buildV1Record({
              sequence: one.sequence + 1,
              recordedAtMs: one.purchase.atMs + 1000,
              kind: 'purchase.not_charged',
              payload: JSON.stringify({ purchase: one.purchase.purchase }),
            }),
          ]
        : [],
    ),
    extraSQL: [
      ACTIONS_TABLE,
      PURCHASES_TABLE,
      ...placed.map((one) => buildPurchaseRow(one.purchase, one.sequence)),
    ],
  };
}

function buildPurchaseRow(purchase: V1PurchaseFixture, sequence: number): string {
  const task = purchase.task;

  const values = [
    purchase.purchase,
    `action-${purchase.purchase}`,
    1,
    sequence,
    purchase.atMs,
    purchase.amountMicros ?? 8_000_000,
    purchase.currency ?? 'USD',
    purchase.pageTotalMicros ?? null,
    purchase.chargedMicros ?? null,
    purchase.rate ?? null,
    purchase.merchant,
    purchase.status ?? 'paid',
    purchase.allowedBy ?? 'rule',
    null,
    null,
    pickOriginKind(task),
    task ?? null,
    purchase.card,
    purchase.repeats ?? null,
    purchase.cancelledAtMs ?? null,
    sequence,
  ];

  return `insert into wallet_purchases values (${values.map((value) => toSQL(value)).join(', ')})`;
}

function pickOriginKind(task: string | null | undefined): string | null {
  if (task === undefined) {
    return 'conversation';
  }

  return task === null ? null : 'task';
}

function toSQL(value: number | string | null): string {
  return typeof value === 'string' ? `'${value.replaceAll("'", "''")}'` : String(value);
}
