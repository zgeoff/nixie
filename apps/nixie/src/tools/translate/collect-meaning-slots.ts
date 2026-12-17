import { isRecord } from '@zgeoff/std';
import type { MeaningSlot, SchemaNode, ValuePath } from '../types.ts';
import { isMatchingNode } from './is-matching-node.ts';

// How a union's matching branches combine: every branch must mark a value for an ID or a time, so
// a value is never translated by a guess; any branch marking it is enough for outside text, so a
// value is never shown as nixie's own by a guess.
export type UnionRule = 'every-branch' | 'any-branch';

// The values that the schema marks with the meaning, each with its path, found by walking the value
// and the schema together. In a union only the branches the value matches count.
export function collectMeaningSlots(
  schema: unknown,
  value: unknown,
  meaning: string,
  union: UnionRule = 'every-branch',
): readonly MeaningSlot[] {
  return collectSlots(schema, value, [], { meaning, union });
}

interface Walk {
  readonly meaning: string;
  readonly union: UnionRule;
}

function collectSlots(
  node: unknown,
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly MeaningSlot[] {
  if (!isRecord(node) || value === undefined || value === null) {
    return [];
  }

  if (node['meaning'] === walk.meaning) {
    return [{ path, value, subjectTypes: pickSubjectTypes(node) }];
  }

  return [
    ...collectUnionSlots(node, value, path, walk),
    ...pickBranches(node, 'allOf').flatMap((branch) => collectSlots(branch, value, path, walk)),
    ...collectFieldSlots(node, value, path, walk),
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

function collectUnionSlots(
  node: SchemaNode,
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly MeaningSlot[] {
  const matching = [...pickBranches(node, 'anyOf'), ...pickBranches(node, 'oneOf')].filter(
    (branch) => isMatchingNode(branch, value),
  );

  const found = matching.map((branch) => collectSlots(branch, value, path, walk));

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

function collectDistinctSlots(slots: readonly MeaningSlot[]): readonly MeaningSlot[] {
  const byPath = new Map(slots.map((slot) => [JSON.stringify(slot.path), slot]));

  return [...byPath.values()];
}

function collectFieldSlots(
  node: SchemaNode,
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly MeaningSlot[] {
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
): readonly MeaningSlot[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const leading = Array.isArray(node['prefixItems']) ? node['prefixItems'] : [];

  return value.flatMap((item: unknown, index) => {
    const itemSchema: unknown = index < leading.length ? leading[index] : node['items'];

    return collectSlots(itemSchema, item, [...path, index], walk);
  });
}
