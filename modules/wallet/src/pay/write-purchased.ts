import { PURCHASE_KINDS, PURCHASE_SUBJECT_TYPE } from '../constants.ts';
import type { WalletWriteTx } from '../types.ts';
import type { PayIntent } from './pay-intent.ts';
import { readStarted } from './read-started.ts';

// Keeps a payment that went through, or that may have, and returns the purchase's short ID.
export async function writePurchased(
  tx: Pick<WalletWriteTx, 'append' | 'db' | 'nowMs'>,
  intent: PayIntent,
  status: 'paid' | 'unconfirmed',
): Promise<string | null> {
  const started = await readStarted(tx, intent.purchaseID);

  const event = await tx.append({
    kind: PURCHASE_KINDS.purchased,
    subject: { type: PURCHASE_SUBJECT_TYPE, id: intent.purchaseID },
    clear: {
      actionID: intent.actionID,
      threadID: intent.threadID,
      itemID: intent.itemID,
      purchasedAtMs: started?.atMs ?? tx.nowMs,
      amountMicros: intent.amountMicros,
      currency: intent.amount.currency,
      pageTotalMicros: intent.pageTotalMicros,
      chargedMicros: intent.chargedMicros,
      rate: intent.rate,
      shop: intent.shop,
      cardID: intent.entryID,
      status,
      allowedBy: started?.allowedBy ?? intent.allowedBy,
      repeats: intent.repeats,
    },
  });

  return event.shortID;
}
