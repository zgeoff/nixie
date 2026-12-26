import { buildFieldSchema } from '@heynixie/kernel';
import { hasFileMark } from '../messages/has-file-mark.ts';
import type { AnyMessageType, GivenFiles } from '../types.ts';

// The JSON Schema of each type that marks a file, by the type's stored name.
export function collectFileTypes(
  types: ReadonlyMap<string, AnyMessageType>,
): ReadonlyMap<string, GivenFiles['schema']> {
  const schemas = [...types].map(
    ([name, type]) => [name, buildFieldSchema(type.value, 'output')] as const,
  );

  return new Map(schemas.filter(([, schema]) => hasFileMark(schema)));
}
