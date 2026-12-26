import type { Worker, WorkerContext } from '@heynixie/kernel';
import { toErrorFields } from '@heynixie/logger';
import type { DayRates, RateSource, WalletReadTx, WalletScope } from '../types.ts';
import { writeRates } from './write-rates.ts';

const HOUR_MS = 60 * 60_000;

// Looks every hour, and asks the site when it read no rates today. It asks for every currency at once,
// so the site never learns what you buy.
export function buildRatesWorker(rates: RateSource): Worker<WalletScope> {
  return {
    name: 'rates',
    everyMs: HOUR_MS,
    reaches: () => [{ origin: rates.origin }],
    work: async (context) => {
      const hasRead = await context.read((tx) => readHasReadToday(tx));

      if (hasRead) {
        return;
      }

      const read = await readDayRates(context, rates);

      if (read !== null) {
        await context.write((tx) => writeRates(tx, read));
      }
    },
  };
}

async function readHasReadToday(tx: Pick<WalletReadTx, 'db' | 'nowMs'>): Promise<boolean> {
  const row = await tx.db
    .selectFrom('wallet_rates')
    .select('read_at_ms')
    .limit(1)
    .executeTakeFirst();

  return row !== undefined && toDay(row.read_at_ms) === toDay(tx.nowMs);
}

function toDay(atMs: number): string {
  return new Date(atMs).toISOString().slice(0, 10);
}

async function readDayRates(
  context: Pick<WorkerContext<WalletScope>, 'log' | 'network' | 'signal'>,
  rates: RateSource,
): Promise<DayRates | null> {
  try {
    return await rates.readRates({ network: context.network, signal: context.signal });
  } catch (error) {
    context.log('wallet.rates_read_failed', { ...toErrorFields(error) }, 'warn');

    return null;
  }
}
