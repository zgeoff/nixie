import type { SqlRow } from '../types.ts';

// Core reads only its own tables, whose schema fixes each column's type, so a field of the wrong
// type is a broken invariant and throws.
export function getText(row: SqlRow, column: string): string {
  const value = row[column];

  if (typeof value !== 'string') {
    throw new TypeError(`core expected text in ${column}, found ${typeof value}`);
  }

  return value;
}
