import { sql } from 'kysely';
import { z } from 'zod';
import { rebuildThreads } from '../database/rebuild-threads';
import { withTriggersDropped } from '../database/with-triggers-dropped';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// Rows such as the conversation's task row hold the sequences of these records, so each record
// stays in its place with its content gone. The release before reads the result, so the oldest
// reader stays.
export const surroundingsPurgeMigration: Migration = {
  name: 'purge the records that say whether the user has company',
  up: async (tx) => {
    const found = await readQueryRows(
      sql`select sequence from records where kind = 'conversation.surroundings' limit 1`,
      tx,
      z.object({ sequence: z.number() }),
    );

    if (found.length === 0) {
      return;
    }

    await withTriggersDropped(tx, async () => {
      await sql`update records
        set kind = 'record.purged', thread = null, payload = '{}'
        where kind = 'conversation.surroundings'`.execute(tx);

      await rebuildThreads(tx);
    });
  },
};
