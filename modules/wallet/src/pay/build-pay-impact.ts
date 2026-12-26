import { MICROS } from '../constants.ts';
import type { CheckoutView } from '../types.ts';
import { isTotalUnclear } from './is-total-unclear.ts';
import { pickCardFields } from './pick-card-fields.ts';
import type { PayFacts } from './read-pay-facts.ts';

// What a payment reaches, uses and costs. The rules judge one that waited once more before it types,
// and one whose page or card went since then types nothing, so the parts that are gone are left out.
export function buildPayImpact<View extends CheckoutView>(facts: PayFacts<View>) {
  const view = facts.view;
  const card = 'refusal' in facts.card ? null : facts.card;
  const picked = view === null ? null : pickCardFields(view);
  const frames = picked?.kind === 'picked' ? picked.fields.frames : [];
  const charged = facts.charge?.chargedMicros ?? null;

  return {
    changesData: true,
    undoable: false,
    widensAccess: false,
    destinations:
      view === null
        ? []
        : [
            { kind: 'host' as const, id: view.host },
            ...frames.map((id) => ({ kind: 'payment-frame' as const, id })),
          ],

    // The page sends the payment, and nixie sends nothing of its own.
    contacts: [],
    uses: [
      ...(card === null ? [] : [card.entry, card.group]),
      ...(view === null ? [] : [view.desktop]),
    ],
    price: charged === null ? null : charged / MICROS,
    effects: [
      'wallet.pay' as const,
      ...(facts.repeat === null ? [] : ['wallet.repeat-unconfirmed' as const]),
      ...(charged === null || (view !== null && isTotalUnclear(view, facts.asked.amount.currency))
        ? ['wallet.unclear-total' as const]
        : []),
      ...(card?.isLocked === true ? ['wallet.open-locked' as const] : []),
    ],
  };
}
