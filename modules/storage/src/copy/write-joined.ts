import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readRowNumber } from '../rows/read-row-number.ts';
import type { CopyMark } from '../types.ts';
import { COPY_MARK_TABLE } from './constants.ts';
import { countRows } from './count-rows.ts';
import { readMarkRow } from './read-mark-row.ts';

type JoinRefusal = 'no-mark' | 'apart-incomplete';

export type Joined =
  | { readonly kind: 'joined' }
  | { readonly kind: 'refused'; readonly reason: JoinRefusal };

export interface JoinRequest {
  readonly apartPath: string;
  readonly tables: readonly string[];
}

// Both files carry the same mark. Check the count of rows kept apart when the mark records it.
export async function writeJoined(db: Kysely<unknown>, request: JoinRequest): Promise<Joined> {
  await sql`attach ${request.apartPath} as apart`.execute(db);

  try {
    const data = await readPairMark(db, 'main');
    const apart = await readPairMark(db, 'apart');

    if (data === null || apart === null || !Bun.deepEquals(data, apart)) {
      return { kind: 'refused', reason: 'no-mark' };
    }

    if (
      apart.apartRows !== null &&
      (await countRows(db, 'apart', request.tables)) !== apart.apartRows
    ) {
      return { kind: 'refused', reason: 'apart-incomplete' };
    }

    for (const table of request.tables) {
      await sql`insert or ignore into ${sql.id('main', table)} select * from ${sql.id('apart', table)}`.execute(
        db,
      );
    }

    return { kind: 'joined' };
  } finally {
    await sql`detach apart`.execute(db);
  }
}

interface PairMark extends CopyMark {
  readonly apartRows: number | null;
}

// The mark of one file of the copy, or null when the file carries no whole mark.
async function readPairMark(
  db: Kysely<unknown>,
  schema: 'main' | 'apart',
): Promise<PairMark | null> {
  const mark = await readMarkRow(db, schema);

  if (mark === null) {
    return null;
  }

  const columns =
    await sql`select name from pragma_table_info(${COPY_MARK_TABLE}, ${schema}) where name = 'apart_rows'`.execute(
      db,
    );

  if (columns.rows.length === 0) {
    return { ...mark, apartRows: null };
  }

  const counted = await sql`select apart_rows from ${sql.id(schema, COPY_MARK_TABLE)}`.execute(db);

  const apartRows = readRowNumber(counted.rows[0], 'apart_rows');

  return apartRows === undefined ? null : { ...mark, apartRows };
}
