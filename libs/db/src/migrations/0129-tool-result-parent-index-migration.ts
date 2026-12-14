import { sql } from 'kysely';
import type { Migration } from '../types';

export const toolResultParentIndexMigration: Migration = {
  name: 'index tool results by their parent call',
  up: async (tx) => {
    await sql`create index if not exists records_by_tool_result_parent
      on records (parent)
      where kind = 'tool_result'`.execute(tx);
  },
};
