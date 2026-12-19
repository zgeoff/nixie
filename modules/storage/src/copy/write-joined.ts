import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readRowNumber } from '../rows/read-row-number.ts';
import { readRowString } from '../rows/read-row-string.ts';
import { COPY_MARK_TABLE, LINES_TABLE } from './constants.ts';

type JoinRefusal = 'no-mark' | 'apart-older' | 'apart-other-line';

export type Joined =
  | { readonly kind: 'joined' }
  | { readonly kind: 'refused'; readonly reason: JoinRefusal };

export interface JoinRequest {
  readonly apartPath: string;
  readonly tables: readonly string[];

  // A random ID for the line of history the joined store starts at the seq after the data's.
  readonly lineID: string;
}

// Rows kept apart in an earlier copy would bring back what was deleted since, and rows from another
// line of history hold what that line kept or forgot. The log's seq orders the copies, because the
// clock can go backwards between them.
export async function writeJoined(db: Kysely<unknown>, request: JoinRequest): Promise<Joined> {
  await sql`attach ${request.apartPath} as apart`.execute(db);

  try {
    const marks = await sql`
      select (select max(seq) from ${sql.id('main', COPY_MARK_TABLE)}) as data_seq,
             (select max(seq) from ${sql.id('apart', COPY_MARK_TABLE)}) as apart_seq`.execute(db);

    const dataSeq = readRowNumber(marks.rows[0], 'data_seq');
    const apartSeq = readRowNumber(marks.rows[0], 'apart_seq');

    if (dataSeq === undefined || apartSeq === undefined) {
      return { kind: 'refused', reason: 'no-mark' };
    }

    const lines = await sql`
      select (${buildLineQuery('main', dataSeq)}) as data_line,
             (${buildLineQuery('apart', dataSeq)}) as apart_line`.execute(db);

    const dataLine = readRowString(lines.rows[0], 'data_line');
    const apartLine = readRowString(lines.rows[0], 'apart_line');
    const refusal = pickJoinRefusal({ dataSeq, apartSeq, dataLine, apartLine });

    if (refusal !== null) {
      return { kind: 'refused', reason: refusal };
    }

    for (const table of request.tables) {
      await sql`insert or ignore into ${sql.id('main', table)} select * from ${sql.id('apart', table)}`.execute(
        db,
      );
    }

    await sql`insert into ${sql.id('main', LINES_TABLE)} values (${request.lineID}, ${dataSeq + 1})`.execute(
      db,
    );

    return { kind: 'joined' };
  } finally {
    await sql`detach apart`.execute(db);
  }
}

function buildLineQuery(schema: string, seq: number) {
  return sql`
    select json_extract(line.value, '$.lineID')
      from ${sql.id(schema, COPY_MARK_TABLE)} as mark, json_each(mark.lines) as line
     where json_extract(line.value, '$.fromSeq') <= ${seq}
     order by json_extract(line.value, '$.fromSeq') desc
     limit 1`;
}

interface JoinMarks {
  readonly dataSeq: number;
  readonly apartSeq: number;

  // The line each file's mark says its store was on at the data's seq.
  readonly dataLine: string | undefined;
  readonly apartLine: string | undefined;
}

function pickJoinRefusal(marks: JoinMarks): JoinRefusal | null {
  if (marks.dataLine === undefined || marks.apartLine === undefined) {
    return 'no-mark';
  }

  if (marks.apartSeq < marks.dataSeq) {
    return 'apart-older';
  }

  return marks.dataLine === marks.apartLine ? null : 'apart-other-line';
}
