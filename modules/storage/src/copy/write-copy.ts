import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { readRowNumber } from '../rows/read-row-number.ts';
import { readRowString } from '../rows/read-row-string.ts';
import type { CopyRequest } from '../types.ts';
import { COPY_MARK_TABLE, LINES_TABLE } from './constants.ts';

// Copies the database as it stands at one moment into two new files: the data, and the rows of the
// tables kept apart, which the data file then has none of. Each file carries the copy's mark, with
// the lines of history the store was on, so a store opened from it can tell that it is a copy. The caller makes the files appear as one.
export async function writeCopy(db: Kysely<unknown>, request: CopyRequest): Promise<void> {
  await sql`create table if not exists ${sql.table(LINES_TABLE)} (line_id text primary key, from_seq integer not null) strict`.execute(
    db,
  );

  await sql`insert into ${sql.table(LINES_TABLE)} select ${request.lineID}, 0 where not exists (select 1 from ${sql.table(LINES_TABLE)})`.execute(
    db,
  );

  await sql`vacuum into ${request.dataPath}`.execute(db);
  await sql`attach ${request.dataPath} as copied`.execute(db);

  try {
    await sql`attach ${request.apartPath} as apart`.execute(db);

    try {
      // Read from the copied file itself, so the seq is the one its data holds.
      const highest = await sql`select max(${sql.ref(request.seqFrom.column)}) as seq from ${sql.id(
        'copied',
        request.seqFrom.table,
      )}`.execute(db);

      const seq = readRowNumber(highest.rows[0], 'seq') ?? 0;

      const lines =
        await sql`select json_group_array(json_object('lineID', line_id, 'fromSeq', from_seq)) as lines from (select line_id, from_seq from ${sql.id('copied', LINES_TABLE)} order by from_seq)`.execute(
          db,
        );

      const linesText = readRowString(lines.rows[0], 'lines');

      invariant(linesText !== undefined, 'the copy holds the lines it was given');

      // Freed pages are overwritten, so a row moved apart leaves no trace in the data file.
      await sql`pragma copied.secure_delete = on`.execute(db);

      for (const table of request.apart) {
        const source = sql.id('copied', table);

        await sql`create table ${sql.id('apart', table)} as select * from ${source}`.execute(db);
        await sql`delete from ${source}`.execute(db);
      }

      for (const schema of ['copied', 'apart']) {
        const mark = sql.id(schema, COPY_MARK_TABLE);

        await sql`drop table if exists ${mark}`.execute(db);

        await sql`create table ${mark} (copy_id text not null, taken_at_ms integer not null, seq integer not null, lines text not null) strict`.execute(
          db,
        );

        await sql`insert into ${mark} values (${request.copyID}, ${request.takenAtMs}, ${seq}, ${linesText})`.execute(
          db,
        );
      }
    } finally {
      await sql`detach apart`.execute(db);
    }
  } finally {
    await sql`detach copied`.execute(db);
  }
}
