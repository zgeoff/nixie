import type { SqlRow } from '@heynixie/storage';

interface FieldTypes {
  text: string;
  integer: number;
  blob: Uint8Array;
}

// Reads one column of a row from an events_ table. The schema fixes each column's type, so a
// mismatch is a broken invariant and throws.
export function getRowField<Type extends keyof FieldTypes>(
  row: SqlRow,
  column: string,
  type: Type,
): FieldTypes[Type] {
  const value = findRowField(row, column, type);

  if (value === null) {
    throw new Error(`column ${column} is null`);
  }

  return value;
}

// As getRowField, for a column that may hold null.
export function findRowField<Type extends keyof FieldTypes>(
  row: SqlRow,
  column: string,
  type: Type,
): FieldTypes[Type] | null {
  const value = row[column];

  if (value === null) {
    return null;
  }

  const fields: { [Name in keyof FieldTypes]: FieldTypes[Name] | undefined } = {
    text: typeof value === 'string' ? value : undefined,
    integer: toSafeInteger(value),
    blob: value instanceof Uint8Array ? value : undefined,
  };

  const field = fields[type];

  if (field === undefined) {
    throw new Error(`column ${column} does not hold ${type}`);
  }

  return field;
}

function toSafeInteger(value: SqlRow[string] | undefined): number | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return value;
  }

  if (
    typeof value === 'bigint' &&
    value <= BigInt(Number.MAX_SAFE_INTEGER) &&
    value >= BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    return Number(value);
  }

  return undefined;
}
