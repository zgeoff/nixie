import type { PurchaseRow, WalletReadTx } from '../types.ts';

// Each purchase that repeats and that nobody cancelled, newest first.
export function readRepeatingPurchases(
  tx: Pick<WalletReadTx, 'db'>,
): Promise<readonly PurchaseRow[]> {
  return tx.db
    .selectFrom('wallet_purchases')
    .selectAll()
    .where('repeats', 'is not', null)
    .where('cancelled_at_ms', 'is', null)
    .where('status', '!=', 'not-charged')
    .orderBy('purchased_at_ms', 'desc')
    .orderBy('seq', 'desc')
    .execute();
}
