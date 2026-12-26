import { HOME_CURRENCY } from '../constants.ts';
import { buildCharge } from '../money/build-charge.ts';
import type { Charge } from '../money/build-charge.ts';
import { parseMoneyAmount } from '../money/parse-money-amount.ts';
import { readRate } from '../rates/read-rate.ts';
import { readUnconfirmedRepeat } from '../state/read-unconfirmed-repeat.ts';
import type { Card, CheckoutView, PayPlan, PurchaseRow, WalletReadTx } from '../types.ts';
import type { PayInput } from './build-pay-input.ts';
import { readPayCard } from './read-pay-card.ts';
import type { Refused } from './wallet-refusal.ts';

export type PayAsked = Pick<PayInput, 'amount' | 'submit' | 'viewID'> & {
  readonly entryID?: string;
};

export interface PayFacts<View extends CheckoutView> {
  readonly asked: PayAsked;

  // the declared amount as a plain decimal, or null for text that is none above 0
  readonly amount: string | null;

  // null for an amount that is none
  readonly charge: Charge | null;

  // null for a page that nixie no longer has
  readonly view: View | null;
  readonly card: Card | Refused;

  // the newest equal payment that is unconfirmed, or null
  readonly repeat: PurchaseRow | null;
}

// What nixie knows of a payment before it types anything, with each part that is missing.
export async function readPayFacts<View extends CheckoutView>(
  plan: Pick<PayPlan<View>, 'cards' | 'checkout' | 'conversionMargin'>,
  tx: Pick<WalletReadTx, 'db' | 'nowMs' | 'wired'>,
  asked: PayAsked,
): Promise<PayFacts<View>> {
  const currency = asked.amount.currency;
  const amount = parseAmount(asked.amount);

  const view = await plan.checkout.readView(tx.wired, asked.viewID);
  const card = await readPayCard(tx, plan.cards, asked.entryID);

  const rate = amount === null || currency === HOME_CURRENCY ? null : await readRate(tx, currency);

  const charge =
    amount === null ? null : buildCharge(amount, currency, rate, plan.conversionMargin);

  const repeat =
    charge === null || view === null
      ? null
      : await readUnconfirmedRepeat(tx, {
          shop: view.host,
          amountMicros: charge.amountMicros,
          currency,
        });

  return { asked, amount, charge, view, card, repeat };
}

function parseAmount(declared: PayAsked['amount']): string | null {
  const amount = parseMoneyAmount(declared.value, declared.currency);

  return amount === null || Number(amount) <= 0 ? null : amount;
}
