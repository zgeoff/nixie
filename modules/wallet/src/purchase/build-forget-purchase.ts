import { done } from '@heynixie/kernel';
import { z } from 'zod';
import { ITEM_SUBJECT_TYPE, MARKS_WALLET, PURCHASE_SUBJECT_TYPE } from '../constants.ts';
import { refuseWallet, walletRefusal } from '../pay/wallet-refusal.ts';
import { readPurchase } from '../state/read-purchase.ts';
import type { WalletKit } from '../types.ts';
import { purchaseInput } from './purchase-input.ts';
import { readPurchaseFields } from './read-purchase-fields.ts';

const forgetOutput = z.object({ mayLeaveQuotes: z.literal(true).exactOptional() });

export function buildForgetPurchase(kit: WalletKit) {
  return kit.operation({
    description:
      'Forgets what a purchase bought, with the page that nixie kept of it. The amounts, the shop and the date stay, so each total stays right. Nothing brings the item back.',
    input: purchaseInput,
    content: [],
    output: forgetOutput,
    refusal: walletRefusal,
    describeRefusal: (refusal) => refusal.message,
    impact: (input) => ({
      ...MARKS_WALLET,
      uses: [{ type: PURCHASE_SUBJECT_TYPE, id: input.purchaseID }],
    }),
    describe: async (input, tx) => ({
      sentence: 'Forget what a purchase bought',
      fields: await readPurchaseFields(tx, input.purchaseID),
    }),
    apply: async (tx, input) => {
      const purchase = await readPurchase(tx, input.purchaseID);

      if (purchase === null) {
        return refuseWallet('unknown-purchase', 'No purchase has that ID.');
      }

      const erased = await tx.forget({ type: ITEM_SUBJECT_TYPE, id: purchase.item_id });

      return erased.mayLeaveQuotes === true ? done({ mayLeaveQuotes: true }) : done({});
    },
  });
}
