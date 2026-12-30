import type { FeatureNetwork } from '@heynixie/kernel';
import { z } from 'zod';

export interface FrankfurterRatesOptions {
  // The address of the API, such as https://api.frankfurter.dev/v1.
  readonly url: string;
}

interface AskedRates {
  readonly network: FeatureNetwork;
  readonly signal: AbortSignal;
}

interface FrankfurterDay {
  // What one unit of each currency costs in dollars, by its code, such as 1.084 for EUR.
  readonly dollars: Readonly<Record<string, string>>;
  readonly date: string;
}

export interface FrankfurterRates {
  readonly origin: string;
  readonly readRates: (asked: AskedRates) => Promise<FrankfurterDay | null>;
}

const latestSchema = z.object({
  date: z.iso.date(),

  // How many units of each currency one dollar buys.
  rates: z
    .record(z.string(), z.number().positive())
    .refine((rates) => Object.keys(rates).length > 0),
});

const REQUEST_TIMEOUT_MS = 10_000;

// More digits than the site gives, so nothing it says is lost.
const DIGITS = 8;

// The rates of the newest day that the site holds. It asks for every currency at once, so the site
// never learns which one the user has. An answer that isn't the site's own gives no rates.
export function createFrankfurterRates(options: FrankfurterRatesOptions): FrankfurterRates {
  const latestURL = new URL(options.url);

  latestURL.pathname = `${latestURL.pathname.replace(/\/+$/u, '')}/latest`;

  latestURL.searchParams.set('base', 'USD');

  latestURL.hash = '';

  return {
    origin: latestURL.origin,
    readRates: async (asked) => {
      const response = await asked.network.fetch(latestURL.href, {
        signal: AbortSignal.any([asked.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
      });

      const body: unknown = response.ok ? await response.json().catch(() => null) : null;
      const parsed = latestSchema.safeParse(body);

      return parsed.success
        ? {
            date: parsed.data.date,
            dollars: Object.fromEntries(
              Object.entries(parsed.data.rates).map(([currency, units]) => [
                currency,
                String(Number((1 / units).toPrecision(DIGITS))),
              ]),
            ),
          }
        : null;
    },
  };
}
