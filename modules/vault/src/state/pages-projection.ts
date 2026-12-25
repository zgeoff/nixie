import type { Projection } from '@heynixie/kernel';
import { PAGE_KINDS } from '../constants.ts';
import type { VaultTables } from '../types.ts';
import { parseVaultEvent } from './parse-vault-event.ts';

// The kept pages, so that nixie can drop the oldest.
export const PAGES_PROJECTION: Projection<VaultTables> = {
  name: 'pages',
  version: 1,
  kinds: Object.values(PAGE_KINDS),
  reset: async (db) => {
    await db.deleteFrom('vault_failed_fills').execute();
  },
  apply: async (db, event) => {
    await db
      .insertInto('vault_failed_fills')
      .values({
        page_id: event.subject.id,
        file_id: parseVaultEvent.pageKept(event.clear),
        seq: event.seq,
      })
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('vault_failed_fills').where('page_id', '=', event.subject.id).execute();
  },
};
