import { pickPairIssue } from '@heynixie/backup-set';
import type { CopyMark, PairIssue } from '@heynixie/backup-set';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { match } from 'ts-pattern';
import { COPY_MARK_TABLE, EARLIER_MARK_TABLE, LINES_TABLE } from './constants.ts';
import { readMarkRow } from './read-mark-row.ts';

type JoinRefusal = 'no-mark' | 'apart-older' | 'apart-other-line';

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

// Rows kept apart in an earlier copy would bring back what was deleted since, and rows from another
// line of history hold what that line kept or forgot. The log's seq orders the copies, because the
// clock can go backwards between them.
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
      return { kind: 'refused', reason: toJoinRefusal(issue) };
    }

    for (const table of request.tables) {
      await sql`insert or ignore into ${sql.id('main', table)} select * from ${sql.id('apart', table)}`.execute(
        db,
      );
    }

    await sql`insert into ${sql.id('main', LINES_TABLE)} values (${request.lineID}, ${data.logSeq + 1})`.execute(
      db,
    );

    const isCopy =
      request.putsBack && apart.logSeq === data.logSeq ? await restoreEarlierMark(db) : true;

    await sql`drop table if exists ${sql.id('main', EARLIER_MARK_TABLE)}`.execute(db);

    return { kind: 'joined', isCopy };
  } finally {
    await sql`detach apart`.execute(db);
  }
}

// The mark of one file of the copy, or null when the file carries no whole mark.
async function readPairMark(
  db: Kysely<unknown>,
  schema: 'main' | 'apart',
): Promise<CopyMark | null> {
  const mark = await readMarkRow(db, schema);

  return mark === null || mark.lines.length === 0
    ? null
    : { copyID: mark.copyID, logSeq: mark.seq, lines: mark.lines };
}

function toJoinRefusal(issue: PairIssue): JoinRefusal {
  return match(issue)
    .returnType<JoinRefusal>()
    .with('keys-older', () => 'apart-older')
    .with('other-line', () => 'apart-other-line')
    .exhaustive();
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
