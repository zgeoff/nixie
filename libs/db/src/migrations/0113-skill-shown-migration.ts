import { sql } from 'kysely';
import type { Migration } from '../types';

// One row for each time a context was shown a skill version. A row of a failed step attempt and a
// row of the attempt after it both stay, so the result sequence is part of the key.
export const skillShownMigration: Migration = {
  name: 'create the table of skills shown in a context',
  up: async (tx) => {
    await sql`create table if not exists skill_shown (
      context_key text not null,
      skill_hash text not null,
      thread text not null,
      step_key text,
      generation integer,
      result_sequence integer not null,
      primary key (context_key, skill_hash, result_sequence)
    ) strict`.execute(tx);

    await sql`create index if not exists skill_shown_context on skill_shown (context_key)`.execute(
      tx,
    );
  },
};
