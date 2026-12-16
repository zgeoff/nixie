import type { SqlRow } from '@heynixie/core';
import invariant from 'tiny-invariant';

// The notebook tables are STRICT, so a column of another type than its table declares is a bug.
export function parseColumn(row: SqlRow, table: string, column: string, kind: 'text'): string;
export function parseColumn(row: SqlRow, table: string, column: string, kind: 'integer'): number;

export function parseColumn(
  row: SqlRow,
  table: string,
  column: string,
  kind: 'text?',
): string | null;

export function parseColumn(
  row: SqlRow,
  table: string,
  column: string,
  kind: 'integer?',
): number | null;

export function parseColumn(
  row: SqlRow,
  table: string,
  column: string,
  kind: 'text' | 'integer' | 'text?' | 'integer?',
): string | number | null {
  const value = row[column];
  const isOptional = kind.endsWith('?');
  const type = kind.startsWith('text') ? 'string' : 'number';

  invariant(
    (isOptional && value === null) || typeof value === type,
    `${table}.${column} must be ${kind}`,
  );

  return typeof value === 'string' || typeof value === 'number' ? value : null;
}
