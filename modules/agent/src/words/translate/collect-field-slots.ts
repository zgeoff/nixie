import { isMatchingNode, pickTarget } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { FieldSlot, SchemaNode, ValuePath } from '../types.ts';

// How a union's matching branches combine: every branch for an ID or a time, so nothing is translated
// by a guess; any branch for outside text, so nothing shows as nixie's own by a guess; the first
// branch for a file, as a parse takes it, so a file field never passes a value as text.
export type UnionRule = 'every-branch' | 'any-branch' | 'first-branch';

// The values that the schema marks with the field mark, each with its path, found by walking the value
// and the schema together, following each reference into the schema. In a union only the branches
// the value matches count.
export function collectFieldSlots(
  schema: unknown,
  value: unknown,
  shownItem: string,
  union: UnionRule = 'every-branch',
): readonly FieldSlot[] {
  return collectSlots(schema, value, [], { shownItem, union, root: schema });
}

interface Walk {
  readonly shownItem: string;
  readonly union: UnionRule;
  readonly root: unknown;
}

function collectSlots(
  schema: unknown,
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly FieldSlot[] {
  const node = pickTarget(schema, walk.root);

  if (!isRecord(node) || value === undefined || value === null) {
    return [];
  }

  if (node['field'] === walk.shownItem) {
    return [{ path, value, subjectTypes: pickSubjectTypes(node) }];
  }

  return [
    ...collectUnionSlots(node, value, path, walk),
    ...pickBranches(node, 'allOf').flatMap((branch) => collectSlots(branch, value, path, walk)),
    ...collectPropertySlots(node, value, path, walk),
    ...collectItemSlots(node, value, path, walk),
  ];
}

function pickSubjectTypes(node: SchemaNode): readonly string[] {
  const subjectType = node['subjectType'];
  const listed = node['subjectTypes'];

  if (Array.isArray(listed)) {
    return listed.filter((type) => typeof type === 'string');
  }

  return typeof subjectType === 'string' ? [subjectType] : [];
}

// The marks of fields where the model writes text for a stored value: a short ID, or a time.
const TEXT_MARKS: readonly string[] = ['id', 'time', 'subject'];

function collectUnionSlots(
  node: SchemaNode,
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly FieldSlot[] {
  const matching = [...pickBranches(node, 'anyOf'), ...pickBranches(node, 'oneOf')].filter(
    (branch) => isMatchingNode(branch, value, { root: walk.root, textMarks: TEXT_MARKS }),
  );

  const found = matching.map((branch) => collectSlots(branch, value, path, walk));

  if (walk.union === 'first-branch') {
    return found[0] ?? [];
  }

  if (walk.union === 'any-branch') {
    return collectDistinctSlots(found.flat());
  }

  const [first, ...rest] = found;

  if (first === undefined) {
    return [];
  }

  return first.flatMap((slot) => {
    const key = JSON.stringify(slot.path);
    const others = rest.map((slots) => slots.find((other) => JSON.stringify(other.path) === key));

    if (others.some((other) => other === undefined)) {
      return [];
    }

    const subjectTypes = new Set([
      ...slot.subjectTypes,
      ...others.flatMap((other) => other?.subjectTypes ?? []),
    ]);

    return [{ ...slot, subjectTypes: [...subjectTypes] }];
  });
}

function pickBranches(node: SchemaNode, keyword: string): readonly unknown[] {
  const listed = node[keyword];

  return Array.isArray(listed) ? listed : [];
}

function collectDistinctSlots(slots: readonly FieldSlot[]): readonly FieldSlot[] {
  const byPath = new Map(slots.map((slot) => [JSON.stringify(slot.path), slot]));

  return [...byPath.values()];
}

function collectPropertySlots(
  node: SchemaNode,
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly FieldSlot[] {
  if (!isRecord(value)) {
    return [];
  }

  const properties = isRecord(node['properties']) ? node['properties'] : {};
  const rest = node['additionalProperties'];

  return Object.entries(value).flatMap(([key, child]) => {
    const field = key in properties ? properties[key] : rest;

    return collectSlots(field, child, [...path, key], walk);
  });
}

function collectItemSlots(
  node: SchemaNode,
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly FieldSlot[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const leading = Array.isArray(node['prefixItems']) ? node['prefixItems'] : [];

  return value.flatMap((item: unknown, index) => {
    const itemSchema: unknown = index < leading.length ? leading[index] : node['items'];

    return collectSlots(itemSchema, item, [...path, index], walk);
  });
}
