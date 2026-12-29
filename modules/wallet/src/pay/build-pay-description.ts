import type { Description, DescriptionField } from '@heynixie/kernel';
import { HOME_CURRENCY } from '../constants.ts';
import { formatAmount } from '../money/format-amount.ts';
import type { CheckoutTotal, CheckoutView, PurchaseRow } from '../types.ts';
import type { PayInput } from './build-pay-input.ts';
import type { PayTarget } from './pick-pay-target.ts';

const CARD_LABELS = {
  number: 'Card number field',
  expiry: 'Expiry field',
  expiryMonth: 'Expiry month field',
  expiryYear: 'Expiry year field',
  securityCode: 'Security code field',
};

// The card that you approve. It never holds a part of the payment card.
export function buildPayDescription<View extends CheckoutView>(
  input: Pick<PayInput, 'amount' | 'card' | 'item' | 'repeats' | 'submit' | 'viewID'>,
  target: PayTarget<View>,
): Description {
  const view = target.view;
  const charge = target.charge;
  const declared = formatAmount(charge.amountMicros, input.amount.currency);
  const point = view.controls.find((control) => control.control === input.submit)?.point ?? null;

  const fields: readonly DescriptionField[] = [
    { label: 'Shop', value: target.shop },
    ...(view.host === target.shop ? [] : [{ label: 'Checkout site', value: view.host }]),
    ...target.fields.destinations.map((destination) => ({
      label: target.fields.frames.includes(destination) ? 'Payment frame' : 'Payment destination',
      value: destination,
    })),
    { label: 'Amount', value: declared },
    { label: 'Total on the page', value: formatTotal(view.total) },
    {
      label: 'Price in dollars',
      value:
        charge.chargedMicros === null
          ? 'no exchange rate found'
          : formatAmount(charge.chargedMicros, HOME_CURRENCY),
    },
    { label: 'Item', value: input.item },
    { label: 'Card', value: target.card.label },
    ...(input.card === undefined
      ? []
      : target.fields.controls.map((field) => ({
          label: CARD_LABELS[field.part],
          value: field.control,
        }))),
    { label: 'Repeats', value: input.repeats ?? 'no' },
    ...(target.repeat === null
      ? []
      : [{ label: 'Equal payment', value: formatRepeat(target.repeat) }]),
    ...(view.picture === null
      ? []
      : [{ label: 'Page', file: view.picture, ...(point === null ? {} : { point }) }]),
  ];

  return {
    sentence: `Pay ${declared} for ${input.item} at ${target.shop} with ${target.card.label}`,
    approveLabel: 'Pay',
    fields,

    // Another card, another version of it, or another view needs a new answer.
    basis: `${target.card.entry.id} ${String(target.card.version)} ${input.viewID}`,
  };
}

function formatTotal(total: CheckoutTotal | null): string {
  return total === null ? 'no total found' : `${total.amount} ${total.currency ?? '$'}`;
}

function formatRepeat(repeat: PurchaseRow): string {
  const at = new Date(repeat.purchased_at_ms).toISOString().slice(0, 16).replace('T', ' ');

  return `${repeat.short_id ?? 'a purchase'} of ${at} UTC is still unconfirmed, so it may have charged the card`;
}
