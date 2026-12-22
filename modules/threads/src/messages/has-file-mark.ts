import { isRecord } from '@zgeoff/std';

// Whether a JSON Schema marks a stored file anywhere inside it, its named definitions included.
export function hasFileMark(schema: unknown): boolean {
  if (Array.isArray(schema)) {
    return schema.some((part) => hasFileMark(part));
  }

  return (
    isRecord(schema) &&
    (schema['field'] === 'file' || Object.values(schema).some((part) => hasFileMark(part)))
  );
}
