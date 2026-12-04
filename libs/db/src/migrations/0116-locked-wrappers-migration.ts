import { sql } from 'kysely';
import type { Migration } from '../types';

// The copies of a locked vault entry's secret key. Each row names the passkey whose PRF output wraps
// the copy, and the key store entry that holds the wrapped bytes under a random key ID, so the
// erasure runner captures them. Every row of one entry holds the same salt.
export const lockedWrappersMigration: Migration = {
  name: 'create the wrappers of the locked vault entries',
  up: async (tx) => {
    await sql`create table if not exists locked_wrappers (
      entry_id text not null,
      credential_id text not null,
      key_id text not null unique,
      salt text not null,
      primary key (entry_id, credential_id)
    ) strict`.execute(tx);

    await sql`create index if not exists locked_wrappers_by_credential
      on locked_wrappers (credential_id)`.execute(tx);
  },
};
