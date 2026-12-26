import type { CheckoutView, PayPlan, WalletReadTx } from '../types.ts';
import type { PayIntent } from './pay-intent.ts';
import { pickPayTarget } from './pick-pay-target.ts';
import type { PayTarget } from './pick-pay-target.ts';
import { readPayFacts } from './read-pay-facts.ts';
import type { Refused } from './wallet-refusal.ts';
import { refuseWallet } from './wallet-refusal.ts';

// The payment as it was approved, just before anything is typed, or what changed since.
export async function readReadyPayment<View extends CheckoutView>(
  plan: Pick<PayPlan<View>, 'cards' | 'checkout' | 'conversionMargin'>,
  tx: Pick<WalletReadTx, 'db' | 'nowMs' | 'wired'>,
  intent: PayIntent,
): Promise<PayTarget<View> | Refused> {
  const facts = await readPayFacts(plan, tx, intent);

  if ('refusal' in facts.card || facts.card.version !== intent.version) {
    return refuseWallet(
      'card-changed',
      'The card changed after this was asked for, so nothing was typed and nothing was charged. Ask again.',
    );
  }

  // The rules and you saw an equal payment only when it was unconfirmed as the call was made.
  if (facts.repeat !== null && facts.repeat.seq > intent.startedSeq) {
    return refuseWallet(
      'unconfirmed-repeat',
      'An earlier payment of the same amount to this shop turned unconfirmed after this one was asked for, so nothing was typed and nothing was charged. Ask again, and both show on the card.',
    );
  }

  return pickPayTarget(facts);
}
