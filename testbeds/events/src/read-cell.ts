import type { Sql, SqlValue } from '@heynixie/storage';

// Reads the first column of the first row a query returns, for tests that inspect raw tables.
export function readCell(sql: Sql, text: string): SqlValue | undefined {
  const row = sql.get(text);

  return row === undefined ? undefined : Object.values(row)[0];
}

export function readBlobCell(sql: Sql, text: string): Uint8Array {
  const value = readCell(sql, text);

  if (!(value instanceof Uint8Array)) {
    throw new TypeError(`${text} returned no blob`);
  }

  return value;
}
