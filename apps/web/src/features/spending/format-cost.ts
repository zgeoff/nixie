import { formatAmount } from './format-amount.ts';

// Keep the full microdollar precision when rounding up would overstate the lower bound.
const knownPrice = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 6,
});

export function formatCost(dollars: number, unpriced: number): string {
  if (unpriced === 0) {
    return formatAmount(dollars, null);
  }

  return dollars === 0 ? 'unknown' : `at least ${knownPrice.format(dollars)}`;
}
