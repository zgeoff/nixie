import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { MARKS_WALLET, PURCHASE_KINDS, PURCHASE_SUBJECT_TYPE } from '../constants.ts';
import { refuseWallet, walletRefusal } from '../pay/wallet-refusal.ts';
import { readPurchase } from '../state/read-purchase.ts';
import type { WalletKit } from '../types.ts';
import { purchaseInput } from './purchase-input.ts';
import { readPurchaseFields } from './read-purchase-fields.ts';

const markOutput = z.object({});

export function buildMarkPaid(kit: WalletKit) {
  return kit.operation({
    description: [
      'Marks an unconfirmed purchase as paid.',
      "Use it when the checkout page, a receipt or the shop's order list shows that the payment went through.",
      'If you confirm that no charge went through, use wallet_mark_not_charged.',
      'Marking the purchase as paid leaves spending totals as they are and ends the question about an equal payment because of this purchase.',
    ].join(' '),
    input: purchaseInput,
    content: [],
    output: markOutput,
    refusal: walletRefusal,
    describeRefusal: (refusal) => refusal.message,
    impact: (input) => ({
      ...MARKS_WALLET,
      uses: [{ type: PURCHASE_SUBJECT_TYPE, id: input.purchaseID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Mark a purchase as paid',
      fields: await readPurchaseFields(tx, input.purchaseID),
    }),
    apply: async (tx, input) => {
      const purchase = await readPurchase(tx, input.purchaseID);

      if (purchase === null) {
        return refuseWallet('unknown-purchase', 'No purchase has that ID.');
      }

      if (purchase.status !== 'unconfirmed') {
        return refuseWallet(
          'not-unconfirmed',
          'Only an unconfirmed purchase can be marked as paid.',
        );
      }

      await tx.append({
        kind: PURCHASE_KINDS.paid,
        subject: { type: PURCHASE_SUBJECT_TYPE, id: purchase.purchase_id },
      });

      return done({});
    },
  });
}
