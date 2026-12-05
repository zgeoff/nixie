import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { purchaseCancelledCodec } from '../record/purchase-cancelled-codec';
import type { WalletContext, WalletTables } from '../types';

export type CancelledPurchase =
  | { readonly kind: 'cancelled'; readonly at: number }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'not_repeating' };

// Marks a repeating purchase as cancelled. A second call keeps the first time.
export function writeCancelledPurchase(
  context: WalletContext,
  purchase: string,
): Promise<CancelledPurchase> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<CancelledPurchase> => {
    const row = await tx
      .$extendTables<WalletTables>()
      .selectFrom('wallet_purchases')
      .select(['repeats', 'cancelled_at'])
      .where('purchase', '=', purchase)
      .executeTakeFirst();

    if (row === undefined) {
      return { kind: 'unknown' };
    }

    if (row.repeats === null) {
      return { kind: 'not_repeating' };
    }

    if (row.cancelled_at !== null) {
      return { kind: 'cancelled', at: row.cancelled_at };
    }

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: purchaseCancelledCodec.kind,
        definitions: context.definitions(),
        payload: purchaseCancelledCodec.encode({ purchase }),
      },
    ]);

    const written = await tx
      .$extendTables<WalletTables>()
      .selectFrom('wallet_purchases')
      .select('cancelled_at')
      .where('purchase', '=', purchase)
      .executeTakeFirst();

    return { kind: 'cancelled', at: written?.cancelled_at ?? context.clock.now() };
  });
}
