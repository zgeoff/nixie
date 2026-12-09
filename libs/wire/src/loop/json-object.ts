import { z } from 'zod';

// The same shape as the log's JSON object, which a lib cannot import, so a value that parses here
// can be stored in a record as it is.
const jsonRecordSchema = z.record(z.string(), z.json());

// zod and the log rebuild each object, and assigning `__proto__` sets the prototype, so the key
// would vanish from a stored call's input. Refusing it keeps the stored value whole.
export const jsonObjectSchema = z
  .unknown()
  .refine((value) => !hasProtoKey(value), { message: 'a JSON object holds the key __proto__' })
  .pipe(jsonRecordSchema);

export type JSONObject = z.output<typeof jsonRecordSchema>;

function hasProtoKey(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some((item: unknown) => hasProtoKey(item));
  }

  if (typeof value !== 'object' || value === null) {
    return false;
  }

  return (
    Object.hasOwn(value, '__proto__') ||
    Object.values(value).some((field: unknown) => hasProtoKey(field))
  );
}
