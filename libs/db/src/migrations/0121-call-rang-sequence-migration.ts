import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// A call that nixie rang keeps the sequence of its ring record, which names the thread that rang
// and holds the reason, so the end of the ring can wake that thread.
export const callRangSequenceMigration: Migration = {
  name: 'give a call the sequence of its ring record',
  up: async (tx) => {
    const present = await readQueryRows(
      sql`select name from pragma_table_info('calls')`,
      tx,
      z.object({ name: z.string() }),
    );

    if (!present.some((column) => column.name === 'rang_sequence')) {
      await sql`alter table calls add column rang_sequence integer`.execute(tx);
    }
  },
};
