import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// An action queued before this release has no short ID: its `action.queued` record carries none, so
// the column stays null for it, and a rebuild of the actions projection gives the same rows.
export const actionShortIDsMigration: Migration = {
  name: 'give each action a short ID that the model can read',
  up: async (tx) => {
    const present = await readQueryRows(
      sql`select name from pragma_table_info('actions') where name = 'short_id'`,
      tx,
      z.object({ name: z.string() }),
    );

    if (present.length === 0) {
      await sql`alter table actions add column short_id text`.execute(tx);
    }

    await sql`create unique index if not exists actions_by_short_id
      on actions (short_id) where short_id is not null`.execute(tx);
  },
};
