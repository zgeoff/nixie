import type { ShownModel } from './types.ts';

// What a model costs, in dollars for a million tokens.
export function formatPrices(prices: ShownModel['prices']): string {
  return prices === null
    ? 'Price unknown'
    : `$${String(prices.input)} in and $${String(prices.output)} out per million tokens`;
}
