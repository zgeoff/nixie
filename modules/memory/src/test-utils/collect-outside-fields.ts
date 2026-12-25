import { isRecord } from '@zgeoff/std';

// The paths of the fields marked as text from outside nixie in each branch that holds them.
export function collectOutsideFields(schema: unknown, path: string): readonly string[] {
  if (Array.isArray(schema)) {
    return schema.flatMap((branch) => collectOutsideFields(branch, path));
  }

  if (!isRecord(schema)) {
    return [];
  }

  const properties = isRecord(schema['properties']) ? Object.entries(schema['properties']) : [];

  return [
    ...(schema['field'] === 'outside-text' ? [path] : []),
    ...collectOutsideFields(schema['anyOf'], path),
    ...collectOutsideFields(schema['oneOf'], path),
    ...collectOutsideFields(schema['items'], path),
    ...properties.flatMap(([name, child]) => collectOutsideFields(child, `${path}.${name}`)),
  ];
}
