import { openFakeBrowser } from '@heynixie/browser';
import type { FakeSite } from '@heynixie/browser';
import { assemble, host } from '@heynixie/core';
import type { Actor, Policy } from '@heynixie/core';
import { openMemoryStore } from '@heynixie/fixtures';
import { ledger } from '@heynixie/ledger';
import { purchasing, withBudget } from '@heynixie/purchasing';
import type { Budget } from '@heynixie/purchasing';
import { viaBrowser } from '@heynixie/purchasing-browser';
import { postConfirmed } from '@heynixie/purchasing-ledger';
import { fromVault } from '@heynixie/purchasing-vault';
import { vault } from '@heynixie/vault';

export interface CommerceOptions {
  policy: Policy;
  budget: Budget;
  actor: Actor;
  sites: FakeSite[];
}

export function startCommerce(options: CommerceOptions) {
  return host(async (life) => {
    const store = await life.take(openMemoryStore);

    const book = ledger(store.space('book'));
    const records = vault(store.space('records'));

    const web = await life.take((signal) => openFakeBrowser(options.sites, signal));

    const shop = purchasing({
      space: store.space('purchases'),
      budget: options.budget,
      source: fromVault(records),
      checkout: viaBrowser(web),
    });

    const app = assemble({
      policy: withBudget(options.policy, options.budget),
      features: [records, web.feature, book, shop],
      admit: life.run,
    });

    // Remove this line to stop posting confirmed purchases to the ledger.
    const posting = await life.take((signal) =>
      postConfirmed(shop.confirmed, book.putOnce, signal),
    );

    return { app, caller: app.forActor(options.actor), records, web, posting };
  });
}
