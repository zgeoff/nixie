import { readRowField } from './read-row-field.ts';

// Gives undefined when the field holds another type.
export function readRowString(row: unknown, field: string): string | undefined {
  const value = readRowField(row, field);

  return typeof value === 'string' ? value : undefined;
}
