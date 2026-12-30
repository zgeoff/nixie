import { z } from 'zod';

const MAX_DEPTH = 12;

const schemaNode = z.strictObject({
  type: z.enum(['object', 'array', 'string', 'integer', 'number', 'boolean', 'null']).optional(),
  description: z.string().optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  required: z.array(z.string()).optional(),
  additionalProperties: z.boolean().optional(),
  items: z.unknown().optional(),
  enum: z.array(z.unknown()).min(1).optional(),
});

const record = z.record(z.string(), z.unknown());

// What is wrong with a value for a small part of JSON Schema, each as a sentence that starts with where.
// It reads the whole schema, for an undefined value too, so a schema that isn't supported never passes.
export function buildValueProblems(
  schema: unknown,
  value: unknown,
  path: string,
  depth = 0,
): readonly string[] {
  const parsed = schemaNode.safeParse(schema);

  if (depth > MAX_DEPTH || !parsed.success) {
    return [`${path} has a schema that isn't supported.`];
  }

  const node = parsed.data;

  if (value !== undefined && node.type !== undefined && !isOfType(node.type, value)) {
    return [`${path} must be a ${node.type}.`];
  }

  const isListed =
    value === undefined ||
    node.enum === undefined ||
    node.enum.some((allowed) => formatSorted(allowed) === formatSorted(value));

  const parsedFields = record.safeParse(value);
  const fields = parsedFields.success ? new Map(Object.entries(parsedFields.data)) : null;

  return [
    ...(isListed ? [] : [`${path} is not an allowed value.`]),
    ...collectFieldProblems(node, fields, path),
    ...Object.entries(node.properties ?? {}).flatMap(([name, inner]) =>
      buildValueProblems(inner, fields?.get(name), `${path}.${name}`, depth + 1),
    ),
    ...collectItemProblems(node, value, path, depth),
  ];
}

type SchemaNode = z.infer<typeof schemaNode>;

function isOfType(type: NonNullable<SchemaNode['type']>, value: unknown): boolean {
  if (type === 'integer') {
    return Number.isInteger(value);
  }

  if (type === 'object') {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  if (type === 'array') {
    return Array.isArray(value);
  }

  return type === 'null' ? value === null : typeof value === type;
}

// The same text for two values that differ only in the order of their keys.
function formatSorted(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    const parsed = Array.isArray(inner) ? null : record.safeParse(inner);

    if (parsed?.success !== true) {
      return inner;
    }

    // oxlint-disable-next-line unicorn/no-array-sort -- Firefox 114 lacks Array.prototype.toSorted.
    const entries = Object.entries(parsed.data).sort(([first], [second]) =>
      first < second ? -1 : 1,
    );

    return Object.fromEntries(entries);
  });
}

function collectFieldProblems(
  node: SchemaNode,
  fields: ReadonlyMap<string, unknown> | null,
  path: string,
): readonly string[] {
  if (fields === null) {
    return [];
  }

  const declared = new Set(Object.keys(node.properties ?? {}));

  const missing = (node.required ?? []).filter((name) => !fields.has(name));

  const undeclared =
    node.additionalProperties === false
      ? [...fields.keys()].filter((name) => !declared.has(name))
      : [];

  return [
    ...missing.map((name) => `${path}.${name} is required.`),
    ...undeclared.map((name) => `${path}.${name} is not declared.`),
  ];
}

function collectItemProblems(
  node: SchemaNode,
  value: unknown,
  path: string,
  depth: number,
): readonly string[] {
  if (node.items === undefined) {
    return [];
  }

  return Array.isArray(value) && value.length > 0
    ? value.flatMap((item: unknown, index) =>
        buildValueProblems(node.items, item, `${path}[${String(index)}]`, depth + 1),
      )
    : buildValueProblems(node.items, undefined, `${path}[]`, depth + 1);
}
