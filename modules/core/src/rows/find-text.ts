import type { SqlRow } from '../types.ts';
import { getText } from './get-text.ts';

export function findText(row: SqlRow, column: string): string | null {
  return row[column] === null ? null : getText(row, column);
}
