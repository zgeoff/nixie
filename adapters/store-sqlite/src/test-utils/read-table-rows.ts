import { Database } from 'bun:sqlite';
import { z } from 'zod';

const tableRows = z.array(z.record(z.string(), z.unknown()));

// Every row of one table of a SQLite file, in the order of its key, as any SQLite tool reads it.
export function readTableRows(path: string, table: string): z.output<typeof tableRows> {
  using db = new Database(path, { readonly: true });

  return tableRows.parse(db.query(`select * from "${table}" order by rowid`).all());
}
