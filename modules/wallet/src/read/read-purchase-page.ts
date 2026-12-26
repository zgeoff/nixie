import type { PurchaseRow, WalletReadTx } from '../types.ts';

interface PurchaseQuery {
  readonly limit: number;

  // the last purchase of the page before, or null for the newest ones
  readonly before: PurchaseRow | null;
}

interface PurchasePage {
  readonly purchases: readonly PurchaseRow[];

  // the ID to read on from, or null when no older purchase is left
  readonly next: string | null;
}

// Purchases with the newest first.
export async function readPurchasePage(
  tx: Pick<WalletReadTx, 'db'>,
  query: PurchaseQuery,
): Promise<PurchasePage> {
  const before = query.before;

  const rows = await tx.db
    .selectFrom('wallet_purchases')
    .selectAll()
    .$if(before !== null, (selected) =>
      selected.where((builder) =>
        builder.or([
          builder('purchased_at_ms', '<', before?.purchased_at_ms ?? 0),
          builder.and([
            builder('purchased_at_ms', '=', before?.purchased_at_ms ?? 0),
            builder('seq', '<', before?.seq ?? 0),
          ]),
        ]),
      ),
    )
    .orderBy('purchased_at_ms', 'desc')
    .orderBy('seq', 'desc')
    .limit(query.limit + 1)
    .execute();

  const purchases = rows.slice(0, query.limit);

  return {
    purchases,
    next: rows.length > query.limit ? (purchases.at(-1)?.purchase_id ?? null) : null,
  };
}
