import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// An action that waits for its owner's fresh tap holds no proposal, so the hold needs a column of its
// own. The actions projection sets it from the action.tap_held record and clears it on the answer, so
// a rebuild of the projection gives the rows that this migration leaves.
export const actionTapHoldMigration: Migration = {
  name: 'mark the actions that wait for a fresh tap',
  up: async (tx) => {
    const present = await readQueryRows(
      sql`select name from pragma_table_info('actions') where name = 'is_tap_held'`,
      tx,
      z.object({ name: z.string() }),
    );

    if (present.length === 0) {
      await sql`alter table actions add column is_tap_held integer not null default 0`.execute(tx);
    }
  },
};
