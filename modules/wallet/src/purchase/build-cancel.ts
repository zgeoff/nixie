import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { MARKS_WALLET, PURCHASE_KINDS, PURCHASE_SUBJECT_TYPE } from '../constants.ts';
import { refuseWallet, walletRefusal } from '../pay/wallet-refusal.ts';
import { readPurchase } from '../state/read-purchase.ts';
import type { WalletKit } from '../types.ts';
import { purchaseInput } from './purchase-input.ts';
import { readPurchaseFields } from './read-purchase-fields.ts';

const cancelOutput = z.object({ cancelledAtMs: field.time() });

export function buildCancel(kit: WalletKit) {
  return kit.operation({
    description: [
      'Marks a repeating purchase as cancelled in your own records, so wallet_read stops listing it.',
      "Use it after you cancelled the subscription on the shop's site.",
      'It cancels nothing at the shop, and refuses a purchase that does not repeat.',
    ].join(' '),
    input: purchaseInput,
    content: [],
    output: cancelOutput,
    refusal: walletRefusal,
    describeRefusal: (refusal) => refusal.message,
    impact: (input) => ({
      ...MARKS_WALLET,
      uses: [{ type: PURCHASE_SUBJECT_TYPE, id: input.purchaseID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Mark a repeating purchase as cancelled',
      fields: await readPurchaseFields(tx, input.purchaseID),
    }),
    apply: async (tx, input) => {
      const purchase = await readPurchase(tx, input.purchaseID);

      if (purchase === null) {
        return refuseWallet('unknown-purchase', 'No purchase has that ID.');
      }

      if (purchase.repeats === null) {
        return refuseWallet('not-repeating', 'That purchase does not repeat.');
      }

      // A second call keeps the first time.
      if (purchase.cancelled_at_ms !== null) {
        return done({ cancelledAtMs: purchase.cancelled_at_ms });
      }

      const event = await tx.append({
        kind: PURCHASE_KINDS.cancelled,
        subject: { type: PURCHASE_SUBJECT_TYPE, id: purchase.purchase_id },
      });

      return done({ cancelledAtMs: event.atMs });
    },
  });
}
