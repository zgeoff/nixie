import type { PurchaseRow, WalletReadTx } from '../types.ts';
import { getMonthBounds } from './get-month-bounds.ts';

// The purchases of a month that may have cost money. An unconfirmed one counts until you mark it.
export function readMonthPurchases(
  tx: Pick<WalletReadTx, 'db'>,
  month: string,
): Promise<readonly PurchaseRow[]> {
  const bounds = getMonthBounds(month);

  return tx.db
    .selectFrom('wallet_purchases')
    .selectAll()
    .where('status', '!=', 'not-charged')
    .where('purchased_at_ms', '>=', bounds.fromMs)
    .where('purchased_at_ms', '<', bounds.nextMs)
    .execute();
}
