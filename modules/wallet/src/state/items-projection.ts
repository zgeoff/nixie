import type { Projection } from '@heynixie/kernel';
import { ITEM_KINDS } from '../constants.ts';
import type { WalletTables } from '../types.ts';

// Where the log keeps what you bought, until you forget it.
export const ITEMS_PROJECTION: Projection<WalletTables> = {
  name: 'items',
  version: 1,
  kinds: Object.values(ITEM_KINDS),
  reset: async (db) => {
    await db.deleteFrom('wallet_items').execute();
  },
  apply: async (db, event) => {
    await db
      .insertInto('wallet_items')
      .values({ item_id: event.subject.id, event_id: event.eventID })
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('wallet_items').where('item_id', '=', event.subject.id).execute();
  },
};
