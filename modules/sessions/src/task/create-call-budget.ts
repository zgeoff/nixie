import type { ModelPrices } from '@heynixie/models';
import { buildCallCost } from '@heynixie/models';
import type { ModelCallUsage } from '@heynixie/wire/gateway';

export interface CallBudget {
  readonly onCall: (usage: ModelCallUsage) => Promise<void>;

  // aborts once the priced calls reach the dollars left
  readonly signal: AbortSignal;

  // the turn's own spend
  readonly getSpentDollars: () => number;
}

export function createCallBudget(prices: ModelPrices, leftDollars: number): CallBudget {
  const reached = new AbortController();

  let spentDollars = 0;

  return {
    onCall: (usage) => {
      spentDollars += buildCallCost(usage, prices);

      if (spentDollars >= leftDollars) {
        reached.abort();
      }

      return Promise.resolve();
    },
    signal: reached.signal,
    getSpentDollars: () => spentDollars,
  };
}
