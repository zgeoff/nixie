import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import type { CopyMark, CopyRequest } from '../types.ts';
import { COPY_MARK_TABLE } from './constants.ts';
import { countRows } from './count-rows.ts';
import { readMarkRow } from './read-mark-row.ts';

// Moves the rows of the tables kept apart out of a copied database file and into a file of their
// own. Each file carries the copy's mark. db is a connection with neither file open.
export async function splitCopy(db: Kysely<unknown>, request: CopyRequest): Promise<CopyMark> {
  await sql`attach ${request.dataPath} as copied`.execute(db);

  try {
    await sql`attach ${request.apartPath} as apart`.execute(db);

    try {
      // Freed pages are overwritten, so a row moved apart leaves no trace in the data file.
      await sql`pragma copied.secure_delete = on`.execute(db);

      for (const table of request.apart) {
        const source = sql.id('copied', table);

        await sql`create table ${sql.id('apart', table)} as select * from ${source}`.execute(db);
        await sql`delete from ${source}`.execute(db);
      }

      // A restored store still carries the mark of the backup it came from.
      await sql`drop table if exists ${sql.id('copied', COPY_MARK_TABLE)}`.execute(db);

      const apartRows = await countRows(db, 'apart', request.apart);

      for (const schema of ['copied', 'apart']) {
        const mark = sql.id(schema, COPY_MARK_TABLE);

        await sql`create table ${mark} (copy_id text not null, taken_at_ms integer not null, apart_rows integer not null) strict`.execute(
          db,
        );

        await sql`insert into ${mark} values (${request.copyID}, ${request.takenAtMs}, ${apartRows})`.execute(
          db,
        );
      }

      const written = await readMarkRow(db, 'apart');

      invariant(written !== null, 'the copy holds the mark it was given');

      return { copyID: written.copyID, takenAtMs: written.takenAtMs };
    } finally {
      await sql`detach apart`.execute(db);
    }
  } finally {
    await sql`detach copied`.execute(db);
  }
}
