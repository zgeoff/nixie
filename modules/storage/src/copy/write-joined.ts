import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { readRowNumber } from '../rows/read-row-number.ts';
import type { CopyMark } from '../types.ts';
import { COPY_MARK_TABLE, EARLIER_MARK_TABLE, LINES_TABLE } from './constants.ts';
import { countRows } from './count-rows.ts';
import { pickPairIssue } from './pick-pair-issue.ts';
import type { PairIssue } from './pick-pair-issue.ts';
import { readMarkRow } from './read-mark-row.ts';

type JoinRefusal = 'no-mark' | 'apart-incomplete' | PairIssue;

export type Joined =
  | {
      readonly kind: 'joined';

      // The joined store carries a copy's mark, so what was about to go out may have gone since.
      readonly isCopy: boolean;
    }
  | { readonly kind: 'refused'; readonly reason: JoinRefusal };

export interface JoinRequest {
  readonly apartPath: string;
  readonly tables: readonly string[];

  // A random ID for the line of history the joined store starts at the seq after the data's.
  readonly lineID: string;

  // Puts back the copy that an upgrade took of the store the apart rows come from. When that store's
  // log has no event after the copy, nothing ran on it since, so the joined store carries only the
  // mark that the copied one did.
  readonly putsBack: boolean;
}

// Older copies can have only a later set of keys from the same history. New copies
// carry the same mark on both halves and must stay together.
export async function writeJoined(db: Kysely<unknown>, request: JoinRequest): Promise<Joined> {
  await sql`attach ${request.apartPath} as apart`.execute(db);

  try {
    const data = await readPairMark(db, 'main');
    const apart = await readPairMark(db, 'apart');

    if (data === null || apart === null) {
      return { kind: 'refused', reason: 'no-mark' };
    }

    const issue = pickPairIssue(data, apart);

    if (issue !== null) {
      return { kind: 'refused', reason: issue };
    }

    if (data.apartRows !== null || apart.apartRows !== null) {
      if (!Bun.deepEquals(data, apart)) {
        return { kind: 'refused', reason: 'no-mark' };
      }

      if ((await countRows(db, 'apart', request.tables)) !== apart.apartRows) {
        return { kind: 'refused', reason: 'apart-incomplete' };
      }
    }

    for (const table of request.tables) {
      await sql`insert or ignore into ${sql.id('main', table)} select * from ${sql.id('apart', table)}`.execute(
        db,
      );
    }

    await sql`insert into ${sql.id('main', LINES_TABLE)} values (${request.lineID}, ${data.seq + 1})`.execute(
      db,
    );

    const isCopy = request.putsBack && apart.seq === data.seq ? await restoreEarlierMark(db) : true;

    await sql`drop table if exists ${sql.id('main', EARLIER_MARK_TABLE)}`.execute(db);

    return { kind: 'joined', isCopy };
  } finally {
    await sql`detach apart`.execute(db);
  }
}

interface PairMark extends CopyMark {
  // How many rows the copy put apart, or null for a copy from before copies counted them.
  readonly apartRows: number | null;
}

// The mark of one file of the copy, or null when the file carries no whole mark.
async function readPairMark(
  db: Kysely<unknown>,
  schema: 'main' | 'apart',
): Promise<PairMark | null> {
  const mark = await readMarkRow(db, schema);

  if (mark === null || mark.lines.length === 0) {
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

  return { ...mark, apartRows: readRowNumber(counted.rows[0], 'apart_rows') ?? null };
}

// Gives the store back the mark it had when it was copied, and says whether it had one.
async function restoreEarlierMark(db: Kysely<unknown>): Promise<boolean> {
  const earlier =
    await sql`select name from main.sqlite_schema where name = ${EARLIER_MARK_TABLE}`.execute(db);

  await sql`drop table ${sql.id('main', COPY_MARK_TABLE)}`.execute(db);

  if (earlier.rows.length === 0) {
    return false;
  }

  await sql`alter table ${sql.id('main', EARLIER_MARK_TABLE)} rename to ${sql.id(COPY_MARK_TABLE)}`.execute(
    db,
  );

  return true;
}
