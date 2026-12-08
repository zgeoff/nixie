import type { WriteTransaction } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { readAllowedBy } from '../record/allowed-by-schema';
import { purchaseRecordedCodec } from '../record/purchase-recorded-codec';
import type { purchaseSubmittingCodec } from '../record/purchase-submitting-codec';
import type { WalletContext } from '../types';

type Submitting = ReturnType<typeof purchaseSubmittingCodec.decode>;

export interface RecordedPurchase {
  readonly submitting: Submitting;

  // what the assistant bought, which a forget of the purchase erases
  readonly item: string;

  // micros of the page's currency: the total the guest read last, or null when it found none
  readonly pageTotalMicros: number | null;

  // unconfirmed when nixie could not tell whether the money left
  readonly status: 'paid' | 'unconfirmed';
}

// Writes the `purchase.recorded` record of a purchase whose submit may have gone through, from the
// plain fields that `purchase.submitting` holds. A second write for the same purchase adds nothing,
// because the projection keeps one row for each short ID.
export function writePurchaseRecorded(
  context: WalletContext,
  purchase: RecordedPurchase,
): Promise<void> {
  return withWriteTransaction(context.log.writer, (tx) =>
    writePurchaseRecordedInTransaction(tx, context, purchase),
  );
}

export async function writePurchaseRecordedInTransaction(
  tx: WriteTransaction,
  context: WalletContext,
  purchase: RecordedPurchase,
): Promise<void> {
  const submitting = purchase.submitting;

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: purchaseRecordedCodec.kind,
      definitions: context.definitions(),
      payload: purchaseRecordedCodec.encode({
        purchase: submitting.purchase,
        actionID: submitting.actionID,
        attempt: submitting.attempt,
        amountMicros: submitting.amountMicros,
        currency: submitting.currency,
        pageTotalMicros: purchase.pageTotalMicros,
        chargedMicros: submitting.chargedMicros,
        rate: submitting.rate,
        merchant: submitting.merchant,
        ...(submitting.submittedAt === undefined ? {} : { submittedAt: submitting.submittedAt }),
        status: purchase.status,
        allowedBy: readAllowedBy(submitting),
        ...(submitting.origin === undefined ? {} : { origin: submitting.origin }),
        card: submitting.card,
        repeats: submitting.repeats,
      }),
      erasable: { item: purchase.item },
    },
  ]);
}
