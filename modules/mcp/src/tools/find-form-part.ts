import type { JsonObject, JsonValue } from '@heynixie/kernel';

// The part of a form that a reference names, or undefined for one that names no part of the form's own.
// The whole form, a part inside a part and a name with escapes have no plain target here.
export function findFormPart(form: JsonObject, ref: string): JsonValue | undefined {
  const target = /^#\/(?<word>\$defs|definitions)\/(?<name>[^/~%]+)$/u.exec(ref)?.groups;
  const parts = form[target?.['word'] ?? '$defs'];
  const name = target?.['name'];

  return name !== undefined && isObject(parts) && Object.hasOwn(parts, name)
    ? parts[name]
    : undefined;
}

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
