import { isRecord } from '@zgeoff/std';

// A copy of a top-level object with each named field swapped for its digest, so the log keeps only
// the digest. A value that is not an object, or lacks the field, is kept as it is.
export function buildStoredFields(
  value: unknown,
  fields: readonly string[],
  digest: (text: string) => string,
): unknown {
  if (fields.length === 0 || !isRecord(value)) {
    return value;
  }

  const stored: Record<string, unknown> = { ...value };

  for (const field of fields) {
    const held = stored[field];

    if (held !== undefined) {
      const text = typeof held === 'string' ? held : JSON.stringify(held);

      stored[field] = digest(text);
    }
  }

  return stored;
}
