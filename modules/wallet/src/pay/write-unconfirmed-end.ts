import type { Threads } from '@heynixie/threads';
import { formatAmount } from '../money/format-amount.ts';
import type { WalletWriteTx } from '../types.ts';
import type { PayIntent } from './pay-intent.ts';
import type { unconfirmedMessage } from './unconfirmed-message.ts';
import { writePurchased } from './write-purchased.ts';

export interface UnconfirmedPlan {
  readonly deliver: Threads<{ readonly unconfirmed: typeof unconfirmedMessage }>['deliver'];
  readonly ownerName: string;
}

// Keeps a payment that was cut off as unconfirmed, and tells the thread that paid, because no result
// says it.
export async function writeUnconfirmedEnd(
  tx: Pick<WalletWriteTx, 'append' | 'db' | 'nowMs' | 'wired'>,
  plan: UnconfirmedPlan,
  intent: PayIntent,
): Promise<void> {
  const shortID = await writePurchased(tx, intent, 'unconfirmed');

  if (intent.threadID !== null) {
    await plan.deliver(tx.wired, intent.threadID, 'unconfirmed', {
      key: intent.purchaseID,
      value: {
        purchase: shortID ?? 'the purchase',
        amount: formatAmount(intent.amountMicros, intent.amount.currency),
        shop: intent.shop,
        ownerName: plan.ownerName,
      },
      copies: [],
      wake: true,
    });
  }
}
