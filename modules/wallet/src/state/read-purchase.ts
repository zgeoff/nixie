import type { PurchaseRow, WalletReadTx } from '../types.ts';

// Null for an ID that names no purchase.
export async function readPurchase(
  tx: Pick<WalletReadTx, 'db'>,
  purchaseID: string,
): Promise<PurchaseRow | null> {
  const row = await tx.db
    .selectFrom('wallet_purchases')
    .selectAll()
    .where('purchase_id', '=', purchaseID)
    .executeTakeFirst();

  return row ?? null;
}
