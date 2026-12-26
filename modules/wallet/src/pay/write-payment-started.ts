import { PURCHASE_KINDS, PURCHASE_SUBJECT_TYPE } from '../constants.ts';
import type { AllowedBy, WalletWriteTx } from '../types.ts';
import type { PayIntent } from './pay-intent.ts';

// Notes that the card is about to be typed. From here on nothing tries the payment again.
export async function writePaymentStarted(
  tx: Pick<WalletWriteTx, 'append'>,
  intent: Pick<PayIntent, 'actionID' | 'purchaseID'>,
  allowedBy: AllowedBy,
): Promise<void> {
  await tx.append({
    kind: PURCHASE_KINDS.started,
    subject: { type: PURCHASE_SUBJECT_TYPE, id: intent.purchaseID },
    clear: { actionID: intent.actionID, allowedBy },
  });
}
