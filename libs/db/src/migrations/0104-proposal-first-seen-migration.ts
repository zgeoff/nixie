import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

const seenSchema = z.object({
  proposal_id: z.string(),
  seen_at: z.number(),
});

// The column holds the time a card first stayed on the user's screen. The backfill reads it from
// the seen records, as the proposals projection folds it from each new one.
export const proposalFirstSeenMigration: Migration = {
  name: 'record when each proposal was first seen',
  up: async (tx) => {
    const columns = await readQueryRows(
      sql`select name from pragma_table_info('proposals') where name = 'first_seen_at'`,
      tx,
      z.object({ name: z.string() }),
    );

    if (columns.length === 0) {
      await sql`alter table proposals add column first_seen_at integer`.execute(tx);
    }

    const seen = await readQueryRows(
      sql`select json_extract(payload, '$.proposalID') as proposal_id,
          json_extract(payload, '$.seenAt') as seen_at
        from records
        where kind = 'proposals.seen'
        order by sequence`,
      tx,
      seenSchema,
    );

    for (const entry of seen) {
      await sql`update proposals set first_seen_at = ${entry.seen_at}
        where proposal_id = ${entry.proposal_id} and first_seen_at is null`.execute(tx);
    }
  },
};
