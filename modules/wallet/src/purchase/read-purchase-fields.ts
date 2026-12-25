import type { DescriptionField } from '@heynixie/kernel';
import { formatAmount } from '../money/format-amount.ts';
import { readItems } from '../state/read-items.ts';
import { readPurchase } from '../state/read-purchase.ts';
import type { WalletReadTx } from '../types.ts';

// The lines of a card about one purchase. Empty for an ID that names none.
export async function readPurchaseFields(
  tx: Pick<WalletReadTx, 'db' | 'readPayloads'>,
  purchaseID: string,
): Promise<readonly DescriptionField[]> {
  const purchase = await readPurchase(tx, purchaseID);

  if (purchase === null) {
    return [];
  }

  const items = await readItems(tx, [purchase.item_id]);

  const item = items.get(purchase.item_id);

  return [
    { label: 'Shop', value: purchase.shop },
    { label: 'Amount', value: formatAmount(purchase.amount_micros, purchase.currency) },
    ...(item === undefined ? [] : [{ label: 'Item', value: item }]),
  ];
}
