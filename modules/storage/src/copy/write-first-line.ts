import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { LINES_TABLE } from './constants.ts';

// Gives a store that no copy or restore has given a line of history its first one.
export async function writeFirstLine(db: Kysely<unknown>, lineID: string): Promise<void> {
  await sql`create table if not exists ${sql.table(LINES_TABLE)} (line_id text primary key, from_seq integer not null) strict`.execute(
    db,
  );

  await sql`insert into ${sql.table(LINES_TABLE)} select ${lineID}, 0 where not exists (select 1 from ${sql.table(LINES_TABLE)})`.execute(
    db,
  );
}
