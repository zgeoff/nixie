import { assemble, host } from '@heynixie/core';
import type { Actor, Policy } from '@heynixie/core';
import { openMemoryStore } from '@heynixie/fixtures';
import { openFakeMerchant } from '@heynixie/merchant';
import type { FakeMerchantOptions } from '@heynixie/merchant';
import { purchasing, withBudget } from '@heynixie/purchasing';
import type { Budget } from '@heynixie/purchasing';

export interface CheckoutOptions {
  policy: Policy;
  budget: Budget;
  actor: Actor;
  merchant: FakeMerchantOptions;
}

export function startCheckout(options: CheckoutOptions) {
  return host(async (life) => {
    const store = await life.take(openMemoryStore);
    const merchant = await life.take(() => openFakeMerchant(options.merchant));

    const shop = purchasing({
      space: store.space('purchases'),
      budget: options.budget,
      source: merchant.source,
      checkout: merchant.checkout,
    });

    const app = assemble({
      policy: withBudget(options.policy, options.budget),
      features: [shop],
      admit: life.run,
    });

    return { app, caller: app.forActor(options.actor), merchant };
  });
}
