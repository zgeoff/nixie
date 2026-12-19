import type { JsonValue } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';

const A_TIME = '2027-01-01T09:00:00+00:00';

// A value of the shape an operation returns, for a run that does nothing. Each list holds one entry, so
// a loop over it runs once.
export function buildPlaceholder(schema: unknown): JsonValue {
  if (!isRecord(schema)) {
    return null;
  }

  if (schema['meaning'] === 'time') {
    return A_TIME;
  }

  if (schema['meaning'] === 'subject') {
    return 'x1';
  }

  if ('const' in schema) {
    return toPlain(schema['const']);
  }

  if (Array.isArray(schema['enum'])) {
    return toPlain(schema['enum'][0]);
  }

  const branches: unknown = schema['anyOf'] ?? schema['oneOf'];

  if (Array.isArray(branches)) {
    const filled = branches.find((branch) => isRecord(branch) && branch['type'] !== 'null');

    return buildPlaceholder(filled);
  }

  if (isRecord(schema['properties'])) {
    return Object.fromEntries(
      Object.entries(schema['properties']).map(([name, field]) => [name, buildPlaceholder(field)]),
    );
  }

  return buildPlainPlaceholder(schema);
}

function toPlain(value: unknown): JsonValue {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? value
    : null;
}

function buildPlainPlaceholder(schema: Readonly<Record<string, unknown>>): JsonValue {
  if (schema['type'] === 'array') {
    return [buildPlaceholder(schema['items'])];
  }

  if (schema['type'] === 'object') {
    return {};
  }

  if (schema['type'] === 'string') {
    return 'text';
  }

  if (schema['type'] === 'number' || schema['type'] === 'integer') {
    return 1;
  }

  return schema['type'] === 'boolean' ? true : null;
}
