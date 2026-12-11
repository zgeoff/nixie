import { sql } from 'kysely';
import type { Migration } from '../types';

// The column holds the events a version cites, as the version added record carries them. A version
// written before this one holds none. A release before this one cannot parse a record that carries
// sources, so the oldest reader rises to this migration.
export const memorySourcesMigration: Migration = {
  name: 'record the events each memory version cites',
  up: async (tx) => {
    const columns = await sql`
      select name from pragma_table_info('memory_versions')
      where name = 'sources'`.execute(tx);

    if (columns.rows.length === 0) {
      await sql`alter table memory_versions add column sources text`.execute(tx);
    }
  },
};
