import { readRowField } from './read-row-field.ts';

// Gives undefined when the field holds another type.
export function readRowNumber(row: unknown, field: string): number | undefined {
  const value = readRowField(row, field);

  return typeof value === 'number' ? value : undefined;
}
