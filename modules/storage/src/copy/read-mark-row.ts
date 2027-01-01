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
): Promise<(CopyMark & { readonly apartRows: number }) | null> {
  const table = sql.id(schema, COPY_MARK_TABLE);

  const marks = await sql`select * from ${table} limit 2`.execute(db);

  if (marks.rows.length !== 1) {
    return null;
  }

  const copyID = readRowString(marks.rows[0], 'copy_id');
  const takenAtMs = readRowNumber(marks.rows[0], 'taken_at_ms');
  const apartRows = readRowNumber(marks.rows[0], 'apart_rows');

  return copyID === undefined || takenAtMs === undefined || apartRows === undefined
    ? null
    : { copyID, takenAtMs, apartRows };
}
