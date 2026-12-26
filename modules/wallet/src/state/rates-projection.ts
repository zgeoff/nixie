import type { Projection } from '@heynixie/kernel';
import { RATES_KINDS } from '../constants.ts';
import type { WalletTables } from '../types.ts';
import { parseWalletEvent } from './parse-wallet-event.ts';

// The newest rates, and when nixie read them.
export const RATES_PROJECTION: Projection<WalletTables> = {
  name: 'rates',
  version: 1,
  kinds: Object.values(RATES_KINDS),
  reset: async (db) => {
    await db.deleteFrom('wallet_rates').execute();
  },
  apply: async (db, event) => {
    const rates = parseWalletEvent.rates(event.clear);

    await db.deleteFrom('wallet_rates').execute();

    const rows = Object.entries(rates.dollars).map(([currency, dollars]) => ({
      currency,
      dollars,
      date: rates.date,
      subject_id: event.subject.id,
      read_at_ms: event.atMs,
    }));

    if (rows.length > 0) {
      await db.insertInto('wallet_rates').values(rows).execute();
    }
  },
  forget: () => Promise.resolve(),
};
