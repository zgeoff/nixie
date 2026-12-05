import type { RateSource } from '@heynixie/budgets';
import { z } from 'zod';

export interface FrankfurterRatesOptions {
  // the API's base URL, such as https://api.frankfurter.dev/v1
  readonly apiURL: string;
  readonly fetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const latestSchema = z.object({
  date: z.string().min(1),
  rates: z.record(z.string(), z.number().positive()),
});

const requestTimeoutMs = 10_000;

// The rate between two currencies, from the latest day that the source holds, with that day's date.
// A reply that is not the source's own, or that lacks the currency, gives no rate.
export function buildFrankfurterRates(options: FrankfurterRatesOptions): RateSource {
  return {
    readRate: async (from, to) => {
      const url = `${options.apiURL.replace(/\/+$/u, '')}/latest?base=${encodeURIComponent(from)}&symbols=${encodeURIComponent(to)}`;

      const response = await options.fetch(url, { signal: AbortSignal.timeout(requestTimeoutMs) });

      if (!response.ok) {
        return null;
      }

      const body: unknown = await response.json().catch(() => null);

      const parsed = latestSchema.safeParse(body);

      if (!parsed.success) {
        return null;
      }

      const rate = parsed.data.rates[to];

      return rate === undefined ? null : { rate, date: parsed.data.date };
    },
  };
}
