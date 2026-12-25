import type { Projection } from '@heynixie/kernel';
import { sql } from 'kysely';
import { WEB_KINDS } from '../constants.ts';
import type { WebTables } from '../types.ts';
import { parseSearchedDate } from './parse-searched-date.ts';

// A record of a search holds no words, so nothing erases it.
export const SEARCH_DAYS_PROJECTION: Projection<WebTables> = {
  name: 'search-days',
  version: 1,
  kinds: [WEB_KINDS.searched],
  reset: async (db) => {
    await db.deleteFrom('web_search_days').execute();
  },
  apply: async (db, event) => {
    await db
      .insertInto('web_search_days')
      .values({ date: parseSearchedDate(event.clear), count: 1 })
      .onConflict((conflict) => conflict.column('date').doUpdateSet({ count: sql`count + 1` }))
      .execute();
  },
  forget: () => Promise.resolve(),
};
