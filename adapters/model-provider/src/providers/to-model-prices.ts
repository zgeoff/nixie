import type { ModelPrices, PriceRates } from '../types.ts';
import type { AddedModel } from './types.ts';

type AddedPrices = NonNullable<AddedModel['prices']>;

// The user's own prices with every rate filled in, or null when they gave none.
export function toModelPrices(prices: AddedPrices | undefined): ModelPrices | null {
  if (prices === undefined) {
    return null;
  }

  const longPrompt = prices.longPrompt;

  return {
    ...toRates(prices),
    ...(longPrompt === undefined
      ? {}
      : { longPrompt: { ...toRates(longPrompt), overTokens: longPrompt.overTokens } }),
  };
}

// A cache rate left out counts as the input rate.
function toRates(
  rates: Pick<AddedPrices, 'input' | 'output' | 'cachedInput' | 'cacheWrite' | 'cacheWrite1h'>,
): PriceRates {
  return {
    input: rates.input,
    output: rates.output,
    cachedInput: rates.cachedInput ?? rates.input,
    cacheWrite: rates.cacheWrite ?? rates.input,
    cacheWrite1h: rates.cacheWrite1h ?? rates.input,
  };
}
