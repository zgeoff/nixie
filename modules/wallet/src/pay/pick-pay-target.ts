import { match } from 'ts-pattern';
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
  readonly card: Card;
  readonly fields: CardFields;
  readonly charge: Charge;
  readonly repeat: PurchaseRow | null;
}

// What a payment types into, or why it types nothing.
export function pickPayTarget<View extends CheckoutView>(
  facts: PayFacts<View>,
): PayTarget<View> | Refused {
  const view = facts.view;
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

  if (view === null) {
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

  if (!view.controls.some((control) => control.control === facts.asked.submit)) {
    return refuseWallet(
      'page-changed',
      `The view has no control ${facts.asked.submit}. Read the page again, and ask again with the control that submits the payment.`,
    );
  }

  const charge = facts.charge;
  const repeat = facts.repeat;

  return match(pickCardFields(view))
    .with({ kind: 'picked' }, (picked) => ({
      kind: 'found' as const,
      view,
      card,
      fields: picked.fields,
      charge,
      repeat,
    }))
    .with({ kind: 'no-card-field' }, () =>
      refuseWallet(
        'no-card-field',
        'The page needs one field each for the number, the expiry and the code of a card, on https, in the page or in a frame directly in it. vault_inspect with kind card says why each field was skipped.',
      ),
    )
    .with({ kind: 'posts-elsewhere' }, () =>
      refuseWallet(
        'posts-elsewhere',
        'The form of a card field sends to another site than the shop or its payment frame. Check that this is the real checkout.',
      ),
    )
    .exhaustive();
}
