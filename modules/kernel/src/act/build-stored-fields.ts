import { isRecord } from '@zgeoff/std';

// Long and with no space, so most input schemas still take the record that holds it. A read of a
// waiting action draws its card again from that record, and can't draw it from an input that the
// schema refuses.
const NOT_KEPT = 'nixie-keeps-no-copy-of-this-secret-and-no-digest-of-it-only-this-mark';

// A copy of a top-level object with a mark in place of each named field, so the log keeps nothing of a
// secret. A digest of a short one, such as a card's code, could be matched by trying each. A value
// that is not an object, or lacks the field, is kept as it is.
export function buildStoredFields(value: unknown, fields: readonly string[]): unknown {
  if (fields.length === 0 || !isRecord(value)) {
    return value;
  }

  const marks = fields
    .filter((field) => value[field] !== undefined)
    .map((field) => [field, NOT_KEPT] as const);

  return { ...value, ...Object.fromEntries(marks) };
}
