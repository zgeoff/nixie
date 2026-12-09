import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { purchaseNotChargedCodec } from '../record/purchase-not-charged-codec';
import type { WalletContext, WalletTables } from '../types';

export type NotChargedPurchase =
  | { readonly kind: 'marked' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'not_unconfirmed' };

// Marks an unconfirmed purchase as one that the bank never charged, so no total counts it. A
// purchase that is not unconfirmed stays as it is.
export function writePurchaseNotCharged(
  context: WalletContext,
  purchase: string,
): Promise<NotChargedPurchase> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<NotChargedPurchase> => {
    const row = await tx
      .$extendTables<WalletTables>()
      .selectFrom('wallet_purchases')
      .select('status')
      .where('purchase', '=', purchase)
      .executeTakeFirst();

    if (row === undefined) {
      return { kind: 'unknown' };
    }

    if (row.status !== 'unconfirmed') {
      return { kind: 'not_unconfirmed' };
    }

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: purchaseNotChargedCodec.kind,
        definitions: context.definitions(),
        payload: purchaseNotChargedCodec.encode({ purchase }),
      },
    ]);

    return { kind: 'marked' };
  });
}
