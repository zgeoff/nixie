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

export interface Confirmed {
  subscribe: (listener: (purchase: Purchase) => void) => () => void;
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
  item: z.string().min(1),
  amount: z.number().int().positive(),
});

export function purchasing(dependencies: PurchasingDependencies) {
  const listeners = new Set<(purchase: Purchase) => void>();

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

  const buy = operation({
    help: 'Buy an item from a merchant with the first offered payment method. amount is in whole units and counts against the spending budget',
    example: { merchant: 'seed-shop.example', item: 'Seed trays', amount: 12 },
    input: buyInput,
    output: purchase,
    run: async (input, ctx) => {
      const existing = await dependencies.space.read(purchase, ctx.attempt);

      if (existing) {
        return existing;
      }

      const methods = await readOffers(input.merchant);

      const [method] = methods;

      if (!method) {
        throw new Error(
          `no payment method that both the source and the checkout accept for ${input.merchant}`,
        );
      }

      const receipt = await dependencies.checkout.pay({ key: ctx.attempt, ...input, method });

      dependencies.budget.spend(ctx.attempt, input.amount);

      const saved = await dependencies.space.putOnce(ctx.attempt, {
        id: ctx.attempt,
        ...input,
        method: method.id,
        confirmation: receipt.confirmation,
      });

      for (const listener of listeners) {
        listener(saved);
      }

      return saved;
    },
  });

  const shop = feature('purchasing', 'Buy from a merchant within the spending budget', {
    offers,
    buy,
  });

  return Object.assign(shop, { confirmed });
}
