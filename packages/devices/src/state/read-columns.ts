import type { SqlRow } from '@heynixie/core';
import invariant from 'tiny-invariant';

// The tables' own constraints guarantee each column's type, so a column that fails here is a bug.
export function readColumns(row: SqlRow) {
  const integer = (column: string): number => {
    const value = row[column];

    invariant(typeof value === 'number', () => `devices column ${column} is not a number`);

    return value;
  };

  const text = (column: string): string => {
    const value = row[column];

    invariant(typeof value === 'string', () => `devices column ${column} is not text`);

    return value;
  };

  return {
    text,
    integer,
    optionalText: (column: string): string | null => (row[column] === null ? null : text(column)),
    optionalInteger: (column: string): number | null =>
      row[column] === null ? null : integer(column),
  };
}
