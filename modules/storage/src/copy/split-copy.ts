import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { readRowNumber } from '../rows/read-row-number.ts';
import { readRowString } from '../rows/read-row-string.ts';
import type { CopyMark, CopyRequest } from '../types.ts';
import { COPY_MARK_TABLE, EARLIER_MARK_TABLE, LINES_TABLE } from './constants.ts';
import { countRows } from './count-rows.ts';
import { readMarkRow } from './read-mark-row.ts';

// Moves the rows of the tables kept apart out of a copied database file and into a file of their
// own. Each file carries the copy's mark, with the store's lines of history, and the data keeps any
// mark the store itself still carried. db is a connection with neither file open.
export async function splitCopy(db: Kysely<unknown>, request: CopyRequest): Promise<CopyMark> {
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
        await sql`select json_group_array(json_object('lineID', line_id, 'fromSeq', from_seq)) as lines from (select line_id, from_seq from ${sql.id('copied', LINES_TABLE)} order by from_seq, rowid)`.execute(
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

      const earlier =
        await sql`select name from copied.sqlite_schema where name = ${COPY_MARK_TABLE}`.execute(
          db,
        );

      await sql`drop table if exists ${sql.id('copied', EARLIER_MARK_TABLE)}`.execute(db);

      if (earlier.rows.length > 0) {
        await sql`alter table ${sql.id('copied', COPY_MARK_TABLE)} rename to ${sql.id(EARLIER_MARK_TABLE)}`.execute(
          db,
        );
      }

      const apartRows = await countRows(db, 'apart', request.apart);

      for (const schema of ['copied', 'apart']) {
        const mark = sql.id(schema, COPY_MARK_TABLE);

        await sql`create table ${mark} (copy_id text not null, taken_at_ms integer not null, seq integer not null, lines text not null, apart_rows integer not null) strict`.execute(
          db,
        );

        await sql`insert into ${mark} values (${request.copyID}, ${request.takenAtMs}, ${seq}, ${linesText}, ${apartRows})`.execute(
          db,
        );
      }

      const written = await readMarkRow(db, 'apart');

      invariant(written !== null, 'the copy holds the mark it was given');

      return written;
    } finally {
      await sql`detach apart`.execute(db);
    }
  } finally {
    await sql`detach copied`.execute(db);
  }
}
