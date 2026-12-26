import type { JsonValue } from '../core-tier/types.ts';

export type PlainData =
  | { readonly kind: 'valid'; readonly input: JsonValue }
  | { readonly kind: 'invalid'; readonly issue: string };

// Copies a call's input into frozen plain JSON data. The caller keeps no reference to what the
// policy judges and the operation runs, and a held input stores and reads back unchanged.
export function parsePlainData(input: unknown): PlainData {
  const copy = copyValueSafely(input);

  if (copy.kind === 'invalid') {
    return { kind: 'invalid', issue: `send plain JSON data: ${copy.issue}` };
  }

  return copy;
}

// A getter or a proxy can throw while core reads it.
function copyValueSafely(input: unknown): PlainData {
  try {
    return copyValue(input, '$', 0, new Set());
  } catch (error) {
    return {
      kind: 'invalid',
      issue: `$ could not be read: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

const MAX_DEPTH = 64;

function copyValue(value: unknown, path: string, depth: number, open: Set<object>): PlainData {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return { kind: 'valid', input: value };
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { kind: 'invalid', issue: `${path} is not a finite number` };
    }

    return { kind: 'valid', input: Object.is(value, -0) ? 0 : value };
  }

  if (typeof value !== 'object') {
    return { kind: 'invalid', issue: `${path} is a ${typeof value}` };
  }

  if (depth >= MAX_DEPTH) {
    return { kind: 'invalid', issue: `${path} nests deeper than ${MAX_DEPTH} levels` };
  }

  if (open.has(value)) {
    return { kind: 'invalid', issue: `${path} refers back to itself` };
  }

  open.add(value);

  const copy = Array.isArray(value)
    ? copyArray(value, path, depth, open)
    : copyRecord(value, path, depth, open);

  open.delete(value);

  return copy;
}

function copyArray(
  value: readonly unknown[],
  path: string,
  depth: number,
  open: Set<object>,
): PlainData {
  const items: JsonValue[] = [];

  for (let index = 0; index < value.length; index += 1) {
    if (!(index in value)) {
      return { kind: 'invalid', issue: `${path}[${index}] is a hole` };
    }

    const item = copyValue(value[index], `${path}[${index}]`, depth + 1, open);

    if (item.kind === 'invalid') {
      return item;
    }

    items.push(item.input);
  }

  return { kind: 'valid', input: Object.freeze(items) };
}

function copyRecord(value: object, path: string, depth: number, open: Set<object>): PlainData {
  const prototype: unknown = Object.getPrototypeOf(value);

  if (prototype !== Object.prototype && prototype !== null) {
    return { kind: 'invalid', issue: `${path} is not a plain object` };
  }

  const entries: [string, JsonValue][] = [];

  for (const [key, field] of Object.entries(value)) {
    const item = copyValue(field, `${path}.${key}`, depth + 1, open);

    if (item.kind === 'invalid') {
      return item;
    }

    entries.push([key, item.input]);
  }

  // fromEntries defines each key as an own field, so a `__proto__` key cannot change the prototype.
  return { kind: 'valid', input: Object.freeze(Object.fromEntries(entries)) };
}
