import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readRowNumber } from '../rows/read-row-number.ts';
import { readRowString } from '../rows/read-row-string.ts';
import type { CopyMark } from '../types.ts';

export async function readCopyMark(db: Kysely<unknown>): Promise<CopyMark | null> {
  const table = await sql`select name from sqlite_schema where name = 'storage_copy'`.execute(db);

  if (table.rows.length === 0) {
    return null;
  }

  const marks = await sql`select copy_id, taken_at_ms from storage_copy`.execute(db);

  const copyID = readRowString(marks.rows[0], 'copy_id');
  const takenAtMs = readRowNumber(marks.rows[0], 'taken_at_ms');

  return copyID === undefined || takenAtMs === undefined ? null : { copyID, takenAtMs };
}
