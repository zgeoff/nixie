import type { DatedRate } from '@heynixie/budgets';
import type { PayToolOptions } from './types';

export interface RatePair {
  readonly from: string;
  readonly to: string;
}

// The day's rate from one currency to another, or null when the source gives none or cannot be reached
export async function readPayRate(
  options: PayToolOptions,
  pair: RatePair,
): Promise<DatedRate | null> {
  try {
    return await options.rates.readRate(pair.from, pair.to);
  } catch {
    return null;
  }
}
