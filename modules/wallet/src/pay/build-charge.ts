import type { DatedRate } from '@heynixie/budgets';

export interface PayCharge {
  // micros of the page's currency
  readonly amountMicros: number;

  // USD micros: the estimate of the charge, with the margin for the bank's conversion fee; null for
  // a page in another currency when no rate is known
  readonly chargedMicros: number | null;

  // the rate and its date, null for a page in dollars
  readonly rate: string | null;
}

// The amount of a purchase in dollars. A page in dollars is charged what it says, with no margin. A
// page in another currency converts at the day's rate and adds the margin, rounded up to a micro. A
// page in another currency with no rate has no charge in dollars.
export function buildCharge(
  amount: string,
  currency: string,
  rate: DatedRate | null,
  margin: number,
): PayCharge {
  const amountMicros = Math.round(Number(amount) * 1_000_000);

  if (currency === 'USD') {
    return { amountMicros, chargedMicros: amountMicros, rate: null };
  }

  if (rate === null) {
    return { amountMicros, chargedMicros: null, rate: null };
  }

  const exact = amountMicros * rate.rate * (1 + margin);

  return {
    amountMicros,
    chargedMicros: Math.ceil(Number(exact.toFixed(4))),
    rate: `${String(rate.rate)} on ${rate.date}`,
  };
}
