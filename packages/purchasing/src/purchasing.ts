import type { Space } from '@heynixie/core';
import { feature, operation } from '@heynixie/core';
import { z } from 'zod';
import { pickOffers } from './pick-offers.ts';
import type { Budget, Checkout, PaymentMethod, PaymentSource } from './types.ts';

export const purchase = z.object({
  id: z.string(),
  merchant: z.string(),
  item: z.string(),
  amount: z.number().int().positive(),
  method: z.string(),
  confirmation: z.string(),
});

export type Purchase = z.output<typeof purchase>;

const buyResult = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('bought'), purchase }),
  z.object({ outcome: z.literal('refused'), reason: z.string() }),
]);

export type BuyResult = z.output<typeof buyResult>;

export type ConfirmedListener = (purchase: Purchase) => Promise<void> | void;

export interface Confirmed {
  subscribe: (listener: ConfirmedListener) => () => void;
}

export interface PurchasingDependencies {
  space: Space;
  source: PaymentSource;
  checkout: Checkout;
  budget: Budget;
}

const offer = z.object({ method: z.string(), kind: z.string(), label: z.string() });
const merchantInput = z.object({ merchant: z.string() });

const buyInput = z.object({
  merchant: z.string(),
  method: z.string(),
  kind: z.string(),
  item: z.string().min(1),
  amount: z.number().int().positive(),
});

export function purchasing(dependencies: PurchasingDependencies) {
  const listeners = new Set<ConfirmedListener>();

  const confirmed: Confirmed = {
    subscribe: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };

  const readOffers = async (merchant: string): Promise<PaymentMethod[]> => {
    const [methods, kinds] = await Promise.all([
      dependencies.source.methods(merchant),
      dependencies.checkout.accepts(merchant),
    ]);

    return pickOffers(methods, kinds);
  };

  const offers = operation({
    help: 'List the payment methods that both your payment source and the merchant checkout accept. An empty list means no purchase is possible at that merchant',
    example: { merchant: 'seed-shop.example' },
    input: merchantInput,
    output: z.array(offer),
    run: async (input) => {
      const methods = await readOffers(input.merchant);

      return methods.map((method) => ({
        method: method.id,
        kind: method.kind,
        label: method.label,
      }));
    },
  });

  const notify = async (listener: ConfirmedListener, saved: Purchase): Promise<void> => {
    await listener(saved);
  };

  const buy = operation({
    help: 'Buy an item from a merchant with a payment method and its kind exactly as offers returned them. Returns outcome bought with the purchase, or outcome refused with a reason when that method is not offered. amount is in whole units and counts against the spending budget',
    example: {
      merchant: 'seed-shop.example',
      method: 'card-1',
      kind: 'card',
      item: 'Seed trays',
      amount: 12,
    },
    input: buyInput,
    output: buyResult,
    run: async (input, ctx): Promise<BuyResult> => {
      // Reserve before the first await: the host checks the next purchase's budget as soon as
      // this handler yields, and the reservation must already count.
      const reserved = dependencies.budget.reserve(ctx.attempt, input.amount);
      const paid = { value: false };

      try {
        const existing = await dependencies.space.read(purchase, ctx.attempt);

        if (existing) {
          return { outcome: 'bought', purchase: existing };
        }

        const methods = await readOffers(input.merchant);

        const method = methods.find(
          (candidate) => candidate.id === input.method && candidate.kind === input.kind,
        );

        if (!method) {
          dependencies.budget.release(ctx.attempt);

          return {
            outcome: 'refused',
            reason: `${input.kind} method ${input.method} is not offered at ${input.merchant}; offers lists the methods both sides accept`,
          };
        }

        const receipt = await dependencies.checkout.pay({ key: ctx.attempt, ...input, method });

        paid.value = true;

        const saved = await dependencies.space.putOnce(ctx.attempt, {
          id: ctx.attempt,
          merchant: input.merchant,
          item: input.item,
          amount: input.amount,
          method: method.id,
          confirmation: receipt.confirmation,
        });

        await Promise.allSettled([...listeners].map((listener) => notify(listener, { ...saved })));

        return { outcome: 'bought', purchase: saved };
      } catch (error) {
        if (reserved && !paid.value) {
          dependencies.budget.release(ctx.attempt);
        }

        throw error;
      }
    },
  });

  const shop = feature('purchasing', 'Buy from a merchant within the spending budget', {
    offers,
    buy,
  });

  return Object.assign(shop, { confirmed });
}
