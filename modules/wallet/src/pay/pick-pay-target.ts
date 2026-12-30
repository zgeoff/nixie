import type { Charge } from '../money/build-charge.ts';
import { isSameMoney } from '../money/is-same-money.ts';
import type { Card, CheckoutView, PurchaseRow } from '../types.ts';
import { pickCardFields } from './pick-card-fields.ts';
import type { CardFields } from './pick-card-fields.ts';
import type { PayFacts } from './read-pay-facts.ts';
import type { Refused } from './wallet-refusal.ts';
import { refuseWallet } from './wallet-refusal.ts';

export interface PayTarget<View extends CheckoutView> {
  readonly kind: 'found';
  readonly view: View;
  readonly shop: string;
  readonly card: Card;
  readonly submitOrigin?: string | null;
  readonly fields: CardFields;
  readonly charge: Charge;
  readonly repeat: PurchaseRow | null;
}

// What a payment types into, or why it types nothing.
export function pickPayTarget<View extends CheckoutView>(
  facts: PayFacts<View>,
): PayTarget<View> | Refused {
  const view = facts.view;
  const shop = facts.shop;
  const card = facts.card;
  const currency = facts.asked.amount.currency;

  if (facts.amount === null || facts.charge === null) {
    return refuseWallet(
      'bad-amount',
      'amount.value must be a decimal above 0 with no more digits than the currency has, and amount.currency an ISO code in capitals, such as 8.00 and EUR.',
    );
  }

  if ('refusal' in card) {
    return card;
  }

  if (view === null || shop === null) {
    return refuseWallet(
      'page-changed',
      'No view of a web page has that ID now. Read the page again, and ask again with the new view.',
    );
  }

  const total = view.total;

  if (total !== null && !isSameMoney(total, { amount: facts.amount, currency })) {
    return refuseWallet(
      'total-mismatch',
      `The page shows ${total.amount} ${total.currency ?? '$'}, not ${facts.amount} ${currency}. Read the page again and declare the amount that it shows.`,
    );
  }

  const submit = view.controls.find((control) => control.control === facts.asked.submit);

  if (submit === undefined) {
    return refuseWallet(
      'page-changed',
      `The view has no control ${facts.asked.submit}. Read the page again, and ask again with the control that submits the payment.`,
    );
  }

  const charge = facts.charge;
  const repeat = facts.repeat;
  const submitOrigin = submit.postsTo;
  const fields = pickCardFields(view, facts.asked.card, submitOrigin);

  return fields === null
    ? refuseWallet(
        'no-card-field',
        'Name the controls in card for the number, expiry and security code. Use vault_inspect with kind card to find them. Each needs its own control, on HTTPS in the page or a frame directly in it.',
      )
    : {
        kind: 'found',
        view,
        shop,
        card,
        ...(submitOrigin === undefined ? {} : { submitOrigin }),
        fields,
        charge,
        repeat,
      };
}
