import { sql } from 'kysely';
import type { Migration } from '../types';

export const storedCredentialsMigration: Migration = {
  name: 'keep each key that the user stores for a model profile, sealed under a key of its own',
  up: async (tx) => {
    await sql`create table if not exists stored_credentials (
      name text primary key,
      key_id text not null,
      value_sealed blob not null,
      fingerprint text not null,
      updated_at integer not null
    ) strict`.execute(tx);
  },
};
