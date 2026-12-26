import { Database } from 'bun:sqlite';
import { closeSync, openSync, writeSync } from 'node:fs';
import { z } from 'zod';

const pageRow = z.object({ rootpage: z.int().min(2) });
const sizeRow = z.object({ page_size: z.int() });

// Overwrites the first page of a table or an index in a database file that nobody has open, as a bad
// disk would. The file still opens, and every other page still reads.
export function writeDamagedPage(path: string, name: string): void {
  const db = new Database(path, { readonly: true });

  const page = pageRow.parse(
    db.query('select rootpage from sqlite_schema where name = ?').get(name),
  ).rootpage;

  const size = sizeRow.parse(db.query('pragma page_size').get()).page_size;

  db.close();

  const file = openSync(path, 'r+');

  try {
    writeSync(file, new Uint8Array(size).fill(0xff), 0, size, (page - 1) * size);
  } finally {
    closeSync(file);
  }
}
