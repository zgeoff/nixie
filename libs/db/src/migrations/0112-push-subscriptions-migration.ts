import { sql } from 'kysely';
import type { Migration } from '../types';

// One row for each browser that asked for notices. A plain table: nixie rewrites a row when the
// browser renews its keys, and removes it when the session ends or the push service says it is
// gone, so no audit needs a history.
export const pushSubscriptionsMigration: Migration = {
  name: 'create the table of push subscriptions',
  up: async (tx) => {
    await sql`create table if not exists push_subscriptions (
      endpoint text primary key,
      identity_id text not null,
      p256dh text not null,
      auth text not null,
      generation text not null,
      created_at integer not null
    ) strict`.execute(tx);

    await sql`create index if not exists push_subscriptions_identity
      on push_subscriptions (identity_id)`.execute(tx);
  },
};
