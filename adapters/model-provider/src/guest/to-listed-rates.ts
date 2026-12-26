import type { ModelPrices, PriceRates } from '../types.ts';

interface Cost {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

interface PricedModel {
  readonly id: string;
  readonly provider: string;
  readonly cost: Cost & {
    readonly tiers?: readonly (Cost & { readonly inputTokensAbove: number })[] | undefined;
  };
}

// The rates of a model on the package's list, or null when the list doesn't say what a request costs:
// a router lists 0 or less, because it bills at another model's price, and a price table here holds
// one step for long prompts. A model whose ID ends in :free costs nothing.
export function toListedRates(model: PricedModel): ModelPrices | null {
  const cost = model.cost;
  const tiers = cost.tiers ?? [];
  const isPriced = cost.input > 0 && cost.output > 0;

  if ((!isPriced && !model.id.endsWith(':free')) || tiers.length > 1) {
    return null;
  }

  const isClaude = model.provider === 'anthropic' || /^~?anthropic\//u.test(model.id);
  const [tier] = tiers;

  return {
    ...toRates(cost, isClaude),
    ...(tier === undefined
      ? {}
      : { longPrompt: { ...toRates(tier, isClaude), overTokens: tier.inputTokensAbove } }),
  };
}

// Anthropic charges twice the input for a cache write kept for an hour. Every other price list has one
// price for a cache write.
function toRates(cost: Cost, isClaude: boolean): PriceRates {
  return {
    input: cost.input,
    cacheWrite: cost.cacheWrite,
    cacheWrite1h: isClaude ? cost.input * 2 : cost.cacheWrite,
    cachedInput: cost.cacheRead,
    output: cost.output,
  };
}
