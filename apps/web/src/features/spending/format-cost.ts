import { formatAmount } from './format-amount.ts';
import type { Shown } from './types.ts';

// What a model or a tool cost, or as much of it as nixie knows.
export function formatCost(dollars: number, unpriced: number, shown: Shown): string {
  if (unpriced === 0) {
    return formatAmount(dollars, shown);
  }

  return dollars === 0 ? 'unknown' : `at least ${formatAmount(dollars, shown)}`;
}
