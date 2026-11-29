import { sql } from 'kysely';
import type { Migration } from '../types';

export const backupRestoreChecksMigration: Migration = {
  name: 'create the monthly restore checks of the backups',
  up: async (tx) => {
    await sql`create table if not exists backup_restore_checks (
      requested_at integer primary key,
      state text not null check (state in ('requested', 'passed', 'failed')),
      finished_at integer,
      detail text
    ) strict`.execute(tx);
  },
};
