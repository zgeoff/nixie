import { collectSameMarkCurrencies } from '../money/collect-same-mark-currencies.ts';
import type { PurchaseRow, WalletReadTx } from '../types.ts';

interface EqualPayment {
  readonly shop: string;
  readonly amountMicros: number;
  readonly currency: string;
}

// The newest unconfirmed purchase from the same shop for the same amount, or null. Any two dollars
// count as the same, because a page in bare dollars lets a call name any of them.
export async function readUnconfirmedRepeat(
  tx: Pick<WalletReadTx, 'db'>,
  payment: EqualPayment,
): Promise<PurchaseRow | null> {
  const row = await tx.db
    .selectFrom('wallet_purchases')
    .selectAll()
    .where('status', '=', 'unconfirmed')
    .where('shop', 'in', [payment.shop, `www.${payment.shop}`])
    .where('amount_micros', '=', payment.amountMicros)
    .where('currency', 'in', collectSameMarkCurrencies(payment.currency))
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return row ?? null;
}
