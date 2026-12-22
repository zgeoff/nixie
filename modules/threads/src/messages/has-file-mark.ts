import { isRecord } from '@zgeoff/std';
import { collectSchemaParts } from './collect-schema-parts.ts';

// Whether a JSON Schema marks a stored file anywhere inside it.
export function hasFileMark(schema: unknown): boolean {
  return (
    isRecord(schema) &&
    (schema['field'] === 'file' || collectSchemaParts(schema).some((part) => hasFileMark(part)))
  );
}
