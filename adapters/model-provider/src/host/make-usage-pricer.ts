import type {
  AnswerMessage,
  ModelPrices,
  ModelUsage,
  PriceRates,
  ProviderProfile,
} from '../types.ts';

export type UsagePricer = (usage: ModelUsage, source: AnswerMessage['source']) => number | null;

// Prices one request's usage in dollars from the profile's price table, on the host, from usage the
// host already checked. null for an answer from a model other than the profile's, whose prices this
// table doesn't hold. A profile with no prices gives no pricer.
export function makeUsagePricer(
  profile: ProviderProfile,
  prices: ModelPrices | null,
): UsagePricer | null {
  if (prices === null) {
    return null;
  }

  return (usage, source) =>
    source.model === profile.model ? buildUsageCost(usage, prices, profile.cacheLifetime) : null;
}

function buildUsageCost(
  usage: ModelUsage,
  prices: ModelPrices,
  cacheLifetime: ProviderProfile['cacheLifetime'],
): number {
  const rates = pickRequestRates(
    prices,
    usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens,
  );

  const cacheWriteRate = cacheLifetime === 'long' ? rates.cacheWrite1h : rates.cacheWrite;

  return (
    (usage.inputTokens * rates.input +
      usage.cacheWriteTokens * cacheWriteRate +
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
