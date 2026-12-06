import { schemaArrayKeyword, schemaKeyword, schemaMapKeyword } from '@cfworker/json-schema';

// Copies a schema node with each subschema that it holds replaced by what `change` returns for it.
// Every other keyword keeps its value, so a name under `properties` and a value under `enum` are
// never read as a schema.
export function mapSubschemas(
  node: object,
  change: (subschema: unknown) => unknown,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, mapKeyword(key, value, change)]),
  );
}

function mapKeyword(key: string, value: unknown, change: (subschema: unknown) => unknown): unknown {
  if (Array.isArray(value)) {
    return Object.hasOwn(schemaArrayKeyword, key) ? value.map((child) => change(child)) : value;
  }

  if (typeof value !== 'object' || value === null) {
    return Object.hasOwn(schemaKeyword, key) ? change(value) : value;
  }

  if (Object.hasOwn(schemaMapKeyword, key)) {
    return Object.fromEntries(Object.entries(value).map(([name, child]) => [name, change(child)]));
  }

  if (key === 'dependencies') {
    return Object.fromEntries(
      Object.entries(value).map(([name, child]) => [
        name,
        Array.isArray(child) ? child : change(child),
      ]),
    );
  }

  return Object.hasOwn(schemaKeyword, key) ? change(value) : value;
}
