import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import type { CopyMark } from '../types.ts';
import { COPY_MARK_TABLE } from './constants.ts';
import { readMarkRow } from './read-mark-row.ts';

// Throws on a mark that is there but damaged, because a store read as no copy would not start held,
// and could send again what went out after the copy was taken.
export async function readCopyMark(db: Kysely<unknown>): Promise<CopyMark | null> {
  const table = await sql`select name from sqlite_schema where name = ${COPY_MARK_TABLE}`.execute(
    db,
  );

  if (table.rows.length === 0) {
    return null;
  }

  const mark = await readMarkRow(db, 'main');

  if (mark === null) {
    throw new Error(
      `the copy mark is damaged: ${COPY_MARK_TABLE} must hold one ID, time and row count; restore from the copy's files again`,
    );
  }

  return { copyID: mark.copyID, takenAtMs: mark.takenAtMs };
}
