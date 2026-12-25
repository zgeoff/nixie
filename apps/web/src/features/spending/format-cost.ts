import { formatAmount } from './format-amount.ts';
import type { Shown } from './types.ts';

// What a model or a tool cost, or as much of it as nixie knows.
export function formatCost(dollars: number, unpriced: number, shown: Shown): string {
  const amount = formatAmount(dollars, shown);

  return unpriced === 0 ? amount : `at least ${amount}`;
}
