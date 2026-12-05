import { findCurrencyDigits } from '@heynixie/wire/computer';
import { readPayRate } from './read-pay-rate';
import type { PayToolOptions } from './types';

export interface CardChargeFacts {
  readonly cardCurrency: string | null;
  readonly chargedMicros: number;
}

// The approximate amount on the card's own currency, as `about 13.85 AUD`, or null when the card
// has no currency of its own or the source gives no rate
export async function readCardCharge(
  options: PayToolOptions,
  charge: CardChargeFacts,
): Promise<string | null> {
  if (charge.cardCurrency === null || charge.cardCurrency === 'USD') {
    return null;
  }

  const digits = findCurrencyDigits(charge.cardCurrency);

  const rate = await readPayRate(options, { from: 'USD', to: charge.cardCurrency });

  if (digits === null || rate === null) {
    return null;
  }

  const amount = (charge.chargedMicros / 1_000_000) * rate.rate;

  return `about ${amount.toFixed(digits)} ${charge.cardCurrency}`;
}
