import { sql } from 'kysely';
import type { Migration } from '../types';

export const clientLocksMigration: Migration = {
  name: 'keep the lock and idle deadline of each signed-in client',
  up: async (tx) => {
    await sql`create table if not exists client_locks (
      identity_id text primary key references identities(identity_id) on delete cascade,
      generation integer not null,
      is_manual integer not null,
      idle_ms integer,
      idle_until_ms integer
    ) strict`.execute(tx);
  },
};
