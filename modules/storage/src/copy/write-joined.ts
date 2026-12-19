import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readRowNumber } from '../rows/read-row-number.ts';
import { COPY_MARK_TABLE } from './constants.ts';

export type Joined =
  | { readonly kind: 'joined' }
  | { readonly kind: 'refused'; readonly reason: 'no-mark' | 'apart-older' };

// Puts the rows kept apart back into a data file. Rows from a later copy are right, and what they no
// longer hold stays gone; rows from an earlier one would bring back what was deleted since. The log's
// seq orders the two copies, because the clock can go backwards between them.
export async function writeJoined(
  db: Kysely<unknown>,
  apartPath: string,
  tables: readonly string[],
): Promise<Joined> {
  await sql`attach ${apartPath} as apart`.execute(db);

  try {
    const marks = await sql`
      select (select max(seq) from ${sql.id('main', COPY_MARK_TABLE)}) as data_seq,
             (select max(seq) from ${sql.id('apart', COPY_MARK_TABLE)}) as apart_seq`.execute(db);

    const dataSeq = readRowNumber(marks.rows[0], 'data_seq');
    const apartSeq = readRowNumber(marks.rows[0], 'apart_seq');

    if (dataSeq === undefined || apartSeq === undefined) {
      return { kind: 'refused', reason: 'no-mark' };
    }

    if (apartSeq < dataSeq) {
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
