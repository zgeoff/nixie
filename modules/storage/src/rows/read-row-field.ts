// Reads one field of a row the engine returned, which no type checks. Gives undefined when the row
// is not an object or lacks the field.
export function readRowField(row: unknown, field: string): unknown {
  if (typeof row !== 'object' || row === null || !Object.hasOwn(row, field)) {
    return undefined;
  }

  const value: unknown = Reflect.get(row, field);

  return value;
}
