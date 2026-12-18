import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import type { CopyRequest } from '../types.ts';

// Copies the database as it stands at one moment into two new files: the data, and the rows of the
// tables kept apart, which the data file then has none of. Each file carries the copy's mark, so a
// store opened from it can tell that it is a copy. The caller makes the files appear as one.
export async function writeCopy(db: Kysely<unknown>, request: CopyRequest): Promise<void> {
  await sql`vacuum into ${request.dataPath}`.execute(db);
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

      for (const schema of ['copied', 'apart']) {
        const mark = sql.id(schema, 'storage_copy');

        await sql`drop table if exists ${mark}`.execute(db);

        await sql`create table ${mark} (copy_id text not null, taken_at_ms integer not null) strict`.execute(
          db,
        );

        await sql`insert into ${mark} values (${request.copyID}, ${request.takenAtMs})`.execute(db);
      }
    } finally {
      await sql`detach apart`.execute(db);
    }
  } finally {
    await sql`detach copied`.execute(db);
  }
}
