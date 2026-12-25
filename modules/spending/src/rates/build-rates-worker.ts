import type { Worker, WorkerContext } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import type { DayRates, SecondCurrency, SpendingScope } from '../types.ts';
import { writeRate } from './write-rate.ts';

const DAY_MS = 24 * 60 * 60_000;

// Reads the rate of the second currency once a day. A day with no answer leaves the last rate, and the
// next try comes a day later.
export function buildRatesWorker(show: SecondCurrency): Worker<SpendingScope> {
  return {
    name: 'rates',
    everyMs: DAY_MS,
    reaches: () => [{ origin: show.rates.origin }],
    work: async (context) => {
      const read = await readDayRates(context, show);

      const dollars = read?.dollars[show.currency];

      if (read !== null && dollars !== undefined) {
        await context.write((tx) => writeRate(tx, show.currency, { dollars, date: read.date }));
      }
    },
  };
}

async function readDayRates(
  context: WorkerContext<SpendingScope>,
  show: SecondCurrency,
): Promise<DayRates | null> {
  try {
    return await show.rates.readRates({ network: context.network, signal: context.signal });
  } catch (error) {
    context.log(
      'spending.rate_read_failed',
      { currency: show.currency, ...toErrorFields(error) },
      'warn',
    );

    return null;
  }
}
