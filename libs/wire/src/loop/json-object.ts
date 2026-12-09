import { z } from 'zod';

// The same shape as the log's JSON object, which a lib cannot import, so a value that parses here
// can be stored in a record as it is.
const jsonRecordSchema = z.record(z.string(), z.json());
const protoKeyIssue = { message: 'a JSON object holds the key __proto__' };

export type JSONObject = z.output<typeof jsonRecordSchema>;

// zod and the log rebuild each object, and assigning `__proto__` sets the prototype, so the key
// would vanish from a stored call's input. Refusing it keeps the stored value whole. zod runs a
// pipe from its end when it encodes, so the check at each end sees the value before the rebuild.
export const jsonObjectSchema = z
  .unknown()
  .refine((value) => !hasProtoKey(value), protoKeyIssue)
  .pipe(jsonRecordSchema)
  .pipe(z.custom<JSONObject>((value) => !hasProtoKey(value), protoKeyIssue));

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
