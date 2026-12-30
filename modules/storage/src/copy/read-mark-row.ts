import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readRowNumber } from '../rows/read-row-number.ts';
import { readRowString } from '../rows/read-row-string.ts';
import type { CopyMark } from '../types.ts';
import { COPY_MARK_TABLE } from './constants.ts';

// The mark in one of the open database files, which has the mark's table. Null when the mark lacks
// any part.
export async function readMarkRow(
  db: Kysely<unknown>,
  schema: 'main' | 'apart',
): Promise<CopyMark | null> {
  const table = sql.id(schema, COPY_MARK_TABLE);

  const marks = await sql`select copy_id, taken_at_ms from ${table}`.execute(db);

  const copyID = readRowString(marks.rows[0], 'copy_id');
  const takenAtMs = readRowNumber(marks.rows[0], 'taken_at_ms');

  return copyID === undefined || takenAtMs === undefined ? null : { copyID, takenAtMs };
}
