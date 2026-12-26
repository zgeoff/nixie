import type { ModelPrices, ModelUsage, PriceRates } from '../types.ts';

// What one request's usage costs, in dollars.
export function buildUsageCost(usage: ModelUsage, prices: ModelPrices): number {
  const hourTokens = usage.cacheWriteHourTokens ?? 0;

  const rates = pickRequestRates(
    prices,
    usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens,
  );

  return (
    (usage.inputTokens * rates.input +
      (usage.cacheWriteTokens - hourTokens) * rates.cacheWrite +
      hourTokens * rates.cacheWrite1h +
      usage.cacheReadTokens * rates.cachedInput +
      usage.outputTokens * rates.output) /
    1_000_000
  );
}

// Past the long prompt's length every part of the request takes the long prompt's rates, output
// included, as the providers that price by prompt length charge it.
function pickRequestRates(prices: ModelPrices, promptTokens: number): PriceRates {
  if (prices.longPrompt !== undefined && promptTokens > prices.longPrompt.overTokens) {
    return prices.longPrompt;
  }

  return prices;
}
