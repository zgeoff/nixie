import { sql } from 'kysely';
import type { Migration } from '../types';

// An older reader would leave copies behind when the owner forgets a source.
export const deviceContentCopiesMigration: Migration = {
  name: 'link device reads and saved previews to their sources',
  up: async (tx) => {
    await sql`create table if not exists device_content_copies (
      source_sequence integer not null references records (sequence) on delete cascade,
      result_sequence integer not null references records (sequence) on delete cascade,
      primary key (source_sequence, result_sequence),
      check (source_sequence < result_sequence)
    ) strict`.execute(tx);
  },
};
