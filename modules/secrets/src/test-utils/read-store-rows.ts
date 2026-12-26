import { EVENTS_OWNER } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import { sql } from 'kysely';
import { z } from 'zod';

const TABLES = z.array(z.object({ name: z.string() }));
const ROWS = z.array(z.record(z.string(), z.unknown()));

interface TableRows {
  readonly table: string;
  readonly rows: z.infer<typeof ROWS>;
}

// Every row of every table of the store, whichever package owns it.
export function readStoreRows(
  store: Pick<Store, 'withReadTransaction'>,
): Promise<readonly TableRows[]> {
  return store.withReadTransaction(async (tx) => {
    const db = EVENTS_OWNER.toTables(tx);

    const listed =
      await sql`select name from sqlite_schema where type = 'table' order by name`.execute(db);

    const tables: TableRows[] = [];

    for (const table of TABLES.parse(listed.rows)) {
      const read = await sql`select * from ${sql.table(table.name)}`.execute(db);

      tables.push({ table: table.name, rows: ROWS.parse(read.rows) });
    }

    return tables;
  });
}
