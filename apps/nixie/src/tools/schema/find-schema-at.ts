import { isRecord } from '@zgeoff/std';
import type { SchemaNode } from '../types.ts';

// The subschema that governs the value at a path of an input, or null when none names the path.
// Through an anyOf or a oneOf it takes the first branch that the value fits and that names the next
// step, because a zod union that only one branch could match reports only that branch's issues.
export function findSchemaAt(
  schema: SchemaNode,
  segments: readonly string[],
  value: unknown,
): SchemaNode | null {
  let node: SchemaNode | null = schema;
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

function stepInto(node: SchemaNode, segment: string, value: unknown): SchemaNode | null {
  const properties = node['properties'];

  if (isRecord(properties) && Object.hasOwn(properties, segment)) {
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

function toSchema(value: unknown): SchemaNode | null {
  return isRecord(value) ? value : null;
}

function toBranches(value: unknown): readonly SchemaNode[] {
  const branches: readonly unknown[] = Array.isArray(value) ? value : [];

  return branches.filter((branch) => isRecord(branch));
}

// A branch fits an object that holds each key the branch requires and matches each constant it
// sets, such as the tag of a tagged union.
function isFittingBranch(branch: SchemaNode, value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  const fields = new Map(Object.entries(value));

  const listed = branch['required'];
  const required: readonly unknown[] = Array.isArray(listed) ? listed : [];
  const properties = isRecord(branch['properties']) ? branch['properties'] : {};

  const constants = Object.entries(properties).filter(
    ([key, property]) => fields.has(key) && isRecord(property) && property['const'] !== undefined,
  );

  return (
    required.every((key) => typeof key === 'string' && fields.has(key)) &&
    constants.every(
      ([key, property]) => isRecord(property) && property['const'] === fields.get(key),
    )
  );
}

function findChild(value: unknown, segment: string): unknown {
  if (Array.isArray(value)) {
    return value[Number(segment)];
  }

  return isRecord(value) ? new Map(Object.entries(value)).get(segment) : undefined;
}
