import { HOME_CURRENCY, MICROS } from '../constants.ts';
import type { Rate } from '../types.ts';

export interface Charge {
  // millionths of the page's currency
  readonly amountMicros: number;

  // millionths of a dollar, or null when nixie knows no rate
  readonly chargedMicros: number | null;

  // null for a page in dollars, which needs none
  readonly rate: Rate | null;
}

// What a payment costs in dollars. A page in dollars charges what it says, with no margin. Any other
// amount converts at the day's rate and adds the margin, rounded up.
export function buildCharge(
  amount: string,
  currency: string,
  rate: Rate | null,
  margin: number,
): Charge {
  const amountMicros = Math.round(Number(amount) * MICROS);

  if (currency === HOME_CURRENCY) {
    return { amountMicros, chargedMicros: amountMicros, rate: null };
  }

  if (rate === null) {
    return { amountMicros, chargedMicros: null, rate: null };
  }

  const exact = amountMicros * Number(rate.dollars) * (1 + margin);

  // cut to 4 digits first, or the noise of a float would round a whole number up
  return { amountMicros, chargedMicros: Math.ceil(Number(exact.toFixed(4))), rate };
}
