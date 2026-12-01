import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// The column holds the time the user turned a connection off, or null while it is on. A forget
// never reads it, so a connection that is off can still be forgotten.
export const connectionTurnedOffMigration: Migration = {
  name: 'record when the user turned a connection off',
  up: async (tx) => {
    const columns = await readQueryRows(
      sql`select name from pragma_table_info('connections') where name = 'turned_off_at'`,
      tx,
      z.object({ name: z.string() }),
    );

    if (columns.length === 0) {
      await sql`alter table connections add column turned_off_at integer`.execute(tx);
    }
  },
};
