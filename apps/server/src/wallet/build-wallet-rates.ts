import type { RateSource } from '@heynixie/budgets';
import { buildFrankfurterRates } from '@heynixie/rates-frankfurter';

const defaultRatesURL = 'https://api.frankfurter.dev/v1';

export interface WalletRatesInputs {
  // the exchange-rate source's base URL; the default source's when null
  readonly ratesURL: string | null;

  // the fetch that reads the exchange rates
  readonly fetch: typeof fetch;
}

// The exchange rates that the wallet converts a purchase priced outside dollars by.
export function buildWalletRates(inputs: WalletRatesInputs): RateSource {
  return buildFrankfurterRates({ apiURL: inputs.ratesURL ?? defaultRatesURL, fetch: inputs.fetch });
}
