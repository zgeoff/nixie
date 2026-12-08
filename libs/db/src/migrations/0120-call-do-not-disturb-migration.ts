import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// The single row of call_do_not_disturb holds the user's do-not-disturb setting. A call keeps the
// time it was answered, because a ring is answered some time after it started.
export const callDoNotDisturbMigration: Migration = {
  name: 'create the do-not-disturb table and give a call its answer time',
  up: async (tx) => {
    await sql`create table if not exists call_do_not_disturb (
      id integer primary key check (id = 1),
      is_on integer not null,
      updated_sequence integer not null
    ) strict`.execute(tx);

    const present = await readQueryRows(
      sql`select name from pragma_table_info('calls')`,
      tx,
      z.object({ name: z.string() }),
    );

    if (!present.some((column) => column.name === 'answered_at')) {
      await sql`alter table calls add column answered_at integer`.execute(tx);
    }
  },
};
