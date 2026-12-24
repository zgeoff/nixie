import { isRecord } from '@zgeoff/std';

// How many objects deep a result shows its fields. Two reach the fields of a record in a wrapper, such
// as the note of a found note, and those of each item in a page.
const OBJECT_LEVELS = 2;

// A result's schema with no more than a script needs to take it apart: a list of allowed texts is a
// string, and an object further down shows no fields. A constant stays, because it tells two results
// apart.
export function toRoughSchema(schema: unknown, levels = OBJECT_LEVELS): unknown {
  if (!isRecord(schema) || 'const' in schema) {
    return schema;
  }

  const branches = schema['anyOf'] ?? schema['oneOf'];

  if (Array.isArray(branches)) {
    return { anyOf: branches.map((branch: unknown) => toRoughSchema(branch, levels)) };
  }

  if (Array.isArray(schema['enum'])) {
    return schema['enum'].every((value) => typeof value === 'string') ? { type: 'string' } : schema;
  }

  if (schema['type'] === 'array') {
    return { type: 'array', items: toRoughSchema(schema['items'], levels) };
  }

  if (!isRecord(schema['properties'])) {
    return schema;
  }

  return levels === 0
    ? { type: schema['type'] ?? 'object' }
    : {
        ...schema,
        properties: Object.fromEntries(
          Object.entries(schema['properties']).map(([name, field]) => [
            name,
            toRoughSchema(field, levels - 1),
          ]),
        ),
      };
}
