import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { MARKS_WALLET, PURCHASE_KINDS, PURCHASE_SUBJECT_TYPE } from '../constants.ts';
import { refuseWallet, walletRefusal } from '../pay/wallet-refusal.ts';
import { readPurchase } from '../state/read-purchase.ts';
import type { WalletKit } from '../types.ts';
import { purchaseInput } from './purchase-input.ts';
import { readPurchaseFields } from './read-purchase-fields.ts';

const markOutput = z.object({});

export function buildMarkNotCharged(kit: WalletKit) {
  return kit.operation({
    description:
      'Marks an unconfirmed purchase as one that the bank never charged. No total counts it any more, and an equal payment no longer asks because of it.',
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
      sentence: 'Mark a purchase as never charged',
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
          'Only an unconfirmed purchase can be marked as never charged.',
        );
      }

      await tx.append({
        kind: PURCHASE_KINDS.notCharged,
        subject: { type: PURCHASE_SUBJECT_TYPE, id: purchase.purchase_id },
      });

      return done({});
    },
  });
}
