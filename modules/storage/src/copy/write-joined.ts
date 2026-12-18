import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readRowNumber } from '../rows/read-row-number.ts';

export type Joined =
  | { readonly kind: 'joined' }
  | { readonly kind: 'refused'; readonly reason: 'no-mark' | 'apart-older' };

// Puts the rows kept apart back into a data file. Rows from a later copy are right, and what they no
// longer hold stays gone; rows from an earlier one would bring back what was deleted since.
export async function writeJoined(
  db: Kysely<unknown>,
  apartPath: string,
  tables: readonly string[],
): Promise<Joined> {
  await sql`attach ${apartPath} as apart`.execute(db);

  try {
    const marks = await sql`
      select (select max(taken_at_ms) from main.storage_copy) as data_ms,
             (select max(taken_at_ms) from apart.storage_copy) as apart_ms`.execute(db);

    const dataMs = readRowNumber(marks.rows[0], 'data_ms');
    const apartMs = readRowNumber(marks.rows[0], 'apart_ms');

    if (dataMs === undefined || apartMs === undefined) {
      return { kind: 'refused', reason: 'no-mark' };
    }

    if (apartMs < dataMs) {
      return { kind: 'refused', reason: 'apart-older' };
    }

    for (const table of tables) {
      await sql`insert or ignore into ${sql.id('main', table)} select * from ${sql.id('apart', table)}`.execute(
        db,
      );
    }

    return { kind: 'joined' };
  } finally {
    await sql`detach apart`.execute(db);
  }
}
