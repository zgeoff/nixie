import type { ShownModel } from './types.ts';

// What a model costs, in dollars for a million tokens.
export function formatPrices(prices: ShownModel['prices']): string {
  return prices === null
    ? 'nixie knows no price for it, so what it costs shows as unknown.'
    : `${formatDollars(prices.input)} in and ${formatDollars(prices.output)} out for a million tokens.`;
}

function formatDollars(amount: number): string {
  return `$${String(amount)}`;
}
