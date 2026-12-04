import { sql } from 'kysely';
import type { Migration } from '../types';

// The two columns that a pending entry needs: the time the entry was added, which the notice for a
// pending entry counts from, and whether that notice went out.
export const vaultEntryPendingMigration: Migration = {
  name: 'add the time an entry was added and its notice flag to the vault entries',
  up: async (tx) => {
    await sql`alter table vault_entries add column created_at integer`.execute(tx);

    await sql`alter table vault_entries add column is_noticed integer not null default 0`.execute(
      tx,
    );
  },
};
