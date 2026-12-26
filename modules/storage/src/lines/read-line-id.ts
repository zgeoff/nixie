import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { LINES_TABLE } from '../copy/constants.ts';
import { readRowString } from '../rows/read-row-string.ts';

// The newest line of history the store is on: the one with the highest first seq, which a restore
// starts. Two restores with no write between them start at the same seq, and the later one wrote
// its row last. Null for a store that no copy or restore has given a line yet.
export async function readLineID(db: Kysely<unknown>): Promise<string | null> {
  const table = await sql`select name from sqlite_schema where name = ${LINES_TABLE}`.execute(db);

  if (table.rows.length === 0) {
    return null;
  }

  const newest =
    await sql`select line_id from ${sql.table(LINES_TABLE)} order by from_seq desc, rowid desc limit 1`.execute(
      db,
    );

  return readRowString(newest.rows[0], 'line_id') ?? null;
}
