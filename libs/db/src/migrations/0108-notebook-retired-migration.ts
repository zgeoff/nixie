import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// The column holds the time a note was retired, or null. No earlier record retires a note, so
// nothing is backfilled.
export const notebookRetiredMigration: Migration = {
  name: 'record when each note was retired',
  up: async (tx) => {
    const columns = await readQueryRows(
      sql`select name from pragma_table_info('notebook_notes') where name = 'retired_at'`,
      tx,
      z.object({ name: z.string() }),
    );

    if (columns.length === 0) {
      await sql`alter table notebook_notes add column retired_at integer`.execute(tx);
    }
  },
};
