import type { SqlRow } from '../types.ts';

export function getInteger(row: SqlRow, column: string): number {
  const value = row[column];

  if (typeof value === 'bigint') {
    return Number(value);
  }

  if (typeof value !== 'number') {
    throw new TypeError(`core expected a number in ${column}, found ${typeof value}`);
  }

  return value;
}
