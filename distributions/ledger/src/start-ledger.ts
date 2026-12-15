import { assemble, host } from '@heynixie/core';
import type { Actor, Policy } from '@heynixie/core';
import { openMemoryStore } from '@heynixie/fixtures';
import { ledger } from '@heynixie/ledger';

export interface LedgerOptions {
  policy: Policy;
  actor: Actor;
}

export function startLedger(options: LedgerOptions) {
  return host(async (life) => {
    const store = await life.take(openMemoryStore);

    const app = assemble({
      policy: options.policy,
      features: [ledger(store.space('book'))],
      admit: life.run,
    });

    return { app, manual: app.forActor(options.actor) };
  });
}
