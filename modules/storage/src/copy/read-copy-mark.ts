import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readRowNumber } from '../rows/read-row-number.ts';
import { readRowString } from '../rows/read-row-string.ts';
import type { CopyMark, StoreLine } from '../types.ts';
import { COPY_MARK_TABLE } from './constants.ts';

export async function readCopyMark(db: Kysely<unknown>): Promise<CopyMark | null> {
  const table = await sql`select name from sqlite_schema where name = ${COPY_MARK_TABLE}`.execute(
    db,
  );

  if (table.rows.length === 0) {
    return null;
  }

  const marks =
    await sql`select copy_id, taken_at_ms, seq from ${sql.table(COPY_MARK_TABLE)}`.execute(db);

  const copyID = readRowString(marks.rows[0], 'copy_id');
  const takenAtMs = readRowNumber(marks.rows[0], 'taken_at_ms');
  const seq = readRowNumber(marks.rows[0], 'seq');

  const lineRows = await sql`
    select json_extract(line.value, '$.lineID') as line_id,
           json_extract(line.value, '$.fromSeq') as from_seq
      from ${sql.table(COPY_MARK_TABLE)}, json_each(${sql.ref(`${COPY_MARK_TABLE}.lines`)}) as line
     order by from_seq`.execute(db);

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
