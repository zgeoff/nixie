import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readRowNumber } from '../rows/read-row-number.ts';
import { readRowString } from '../rows/read-row-string.ts';
import type { CopyMark, StoreLine } from '../types.ts';
import { COPY_MARK_TABLE } from './constants.ts';

// The mark in one of the open database files, which has the mark's table. Null when the mark lacks
// any part.
export async function readMarkRow(
  db: Kysely<unknown>,
  schema: 'main' | 'apart',
): Promise<CopyMark | null> {
  const table = sql.id(schema, COPY_MARK_TABLE);

  const marks = await sql`select copy_id, taken_at_ms, seq from ${table}`.execute(db);

  const copyID = readRowString(marks.rows[0], 'copy_id');
  const takenAtMs = readRowNumber(marks.rows[0], 'taken_at_ms');
  const seq = readRowNumber(marks.rows[0], 'seq');

  // In the order the mark keeps them, where the later of two lines with one first seq comes last.
  const lineRows = await sql`
    select json_extract(line.value, '$.lineID') as line_id,
           json_extract(line.value, '$.fromSeq') as from_seq
      from ${table} as mark, json_each(mark.lines) as line
     order by line.key`.execute(db);

  const lines = lineRows.rows.flatMap((row): StoreLine[] => {
    const lineID = readRowString(row, 'line_id');
    const fromSeq = readRowNumber(row, 'from_seq');

    return lineID === undefined || fromSeq === undefined ? [] : [{ lineID, fromSeq }];
  });

  return copyID === undefined ||
    takenAtMs === undefined ||
    seq === undefined ||
    lines.length !== lineRows.rows.length
    ? null
    : { copyID, takenAtMs, seq, lines };
}
