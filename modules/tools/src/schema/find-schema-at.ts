import type { JSONValue } from '@heynixie/log/records';
import type { JsonSchema } from '../types';

// The subschema that governs the value at a path of an instance, or null when none names the path.
// Through an anyOf or a oneOf it takes the first branch that names the next step, because a Zod
// union that only one branch could match reports that branch's issues with no union issue.
export function findSchemaAt(schema: JsonSchema, segments: readonly string[]): JsonSchema | null {
  let node: JsonSchema | null = schema;

  for (const segment of segments) {
    if (node === null) {
      return null;
    }

    node = stepInto(node, segment);
  }

  return node;
}

function stepInto(node: JsonSchema, segment: string): JsonSchema | null {
  const properties = node['properties'];

  if (isObject(properties) && Object.hasOwn(properties, segment)) {
    return toSchema(properties[segment]);
  }

  if (node['items'] !== undefined && /^\d+$/u.test(segment)) {
    return toSchema(node['items']);
  }

  const branches = [...toBranches(node['anyOf']), ...toBranches(node['oneOf'])];

  if (branches.length > 0) {
    return (
      branches.map((branch) => stepInto(branch, segment)).find((found) => found !== null) ?? null
    );
  }

  return toSchema(node['additionalProperties']);
}

function isObject(value: JSONValue | undefined): value is JsonSchema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toSchema(value: JSONValue | undefined): JsonSchema | null {
  return isObject(value) ? value : null;
}

function toBranches(value: JSONValue | undefined): readonly JsonSchema[] {
  return Array.isArray(value) ? value.filter((branch) => isObject(branch)) : [];
}
