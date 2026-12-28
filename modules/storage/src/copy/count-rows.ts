import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { readRowNumber } from '../rows/read-row-number.ts';

// How many rows the tables of one attached database file hold together.
export async function countRows(
  db: Kysely<unknown>,
  schema: string,
  tables: readonly string[],
): Promise<number> {
  let total = 0;

  for (const table of tables) {
    const counted = await sql`select count(*) as total from ${sql.id(schema, table)}`.execute(db);

    const rows = readRowNumber(counted.rows[0], 'total');

    invariant(rows !== undefined, 'a count gives a number');

    total += rows;
  }

  return total;
}
