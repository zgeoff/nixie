import type { JSONValue } from '@heynixie/log/records';
import type { JsonSchema } from '../types';

// The subschema that governs the value at a path of an instance, or null when none names the path.
// Through an anyOf or a oneOf it takes the first branch that the value fits and that names the next
// step, because a Zod union that only one branch could match reports only that branch's issues.
export function findSchemaAt(
  schema: JsonSchema,
  segments: readonly string[],
  value: unknown,
): JsonSchema | null {
  let node: JsonSchema | null = schema;
  let current = value;

  for (const segment of segments) {
    if (node === null) {
      return null;
    }

    node = stepInto(node, segment, current);
    current = findChild(current, segment);
  }

  return node;
}

function stepInto(node: JsonSchema, segment: string, value: unknown): JsonSchema | null {
  const properties = node['properties'];

  if (isObject(properties) && Object.hasOwn(properties, segment)) {
    return toSchema(properties[segment]);
  }

  if (node['items'] !== undefined && /^\d+$/u.test(segment)) {
    return toSchema(node['items']);
  }

  const branches = [...toBranches(node['anyOf']), ...toBranches(node['oneOf'])];

  if (branches.length > 0) {
    const fitting = branches.filter((branch) => isFittingBranch(branch, value));

    return (
      [...fitting, ...branches]
        .map((branch) => stepInto(branch, segment, value))
        .find((found) => found !== null) ?? null
    );
  }

  return toSchema(node['additionalProperties']);
}

function isObject(value: unknown): value is JsonSchema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toSchema(value: JSONValue | undefined): JsonSchema | null {
  return isObject(value) ? value : null;
}

function toBranches(value: JSONValue | undefined): readonly JsonSchema[] {
  const branches: readonly unknown[] = Array.isArray(value) ? value : [];

  return branches.filter((branch) => isObject(branch));
}

// A branch fits an object that holds each key the branch requires and matches each constant it
// sets, such as the tag of a tagged union.
function isFittingBranch(branch: JsonSchema, value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const fields = new Map(Object.entries(value));

  const listed = branch['required'];
  const required: readonly unknown[] = Array.isArray(listed) ? listed : [];
  const properties = isObject(branch['properties']) ? branch['properties'] : {};

  const constants = Object.entries(properties).filter(
    ([key, property]) => fields.has(key) && isObject(property) && property['const'] !== undefined,
  );

  return (
    required.every((key) => typeof key === 'string' && fields.has(key)) &&
    constants.every(
      ([key, property]) => isObject(property) && property['const'] === fields.get(key),
    )
  );
}

function findChild(value: unknown, segment: string): unknown {
  if (Array.isArray(value)) {
    return value[Number(segment)];
  }

  return typeof value === 'object' && value !== null
    ? new Map(Object.entries(value)).get(segment)
    : undefined;
}
