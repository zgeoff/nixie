import { collectValueParts, isMatchingNode, listSchemaNodes } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { TEXT_MARKS } from '../constants.ts';
import type { FieldSlot, SchemaNode, ValuePath } from '../types.ts';

// How a union's matching branches combine: every branch for an ID or a time, so nothing is translated
// by a guess; any branch for text nixie didn't write, so nothing shows as nixie's own by a guess.
export type UnionRule = 'every-branch' | 'any-branch';

// The values that the schema marks with the field mark, each with its path, found by walking the value
// and the schema together, following each reference into the schema. In a union only the branches
// the value matches count.
export function collectFieldSlots(
  schema: unknown,
  value: unknown,
  shownItem: string,
  union: UnionRule = 'every-branch',
): readonly FieldSlot[] {
  return collectSlots(schema, value, [], {
    shownItem,
    union,
    match: {
      root: schema,
      textMarks: TEXT_MARKS,
      known: { pooled: new Map(), alone: new Map() },
    },
    collected: new Map(),
  });
}

interface Walk {
  readonly shownItem: string;
  readonly union: UnionRule;
  readonly match: Parameters<typeof isMatchingNode>[2];

  // What each node gave at each path, because a schema may reach one node by many ways.
  readonly collected: Map<SchemaNode, Map<string, readonly FieldSlot[]>>;
}

function collectSlots(
  schema: unknown,
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly FieldSlot[] {
  if (value === undefined || value === null) {
    return [];
  }

  const found = listSchemaNodes(schema, walk.match.root).flatMap((node) =>
    isRecord(node) ? collectOnce(node, value, path, walk) : [],
  );

  return collectDistinctSlots(found);
}

function collectOnce(
  node: SchemaNode,
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly FieldSlot[] {
  const byPath = walk.collected.get(node) ?? new Map<string, readonly FieldSlot[]>();
  const key = JSON.stringify(path);
  const known = byPath.get(key);

  if (known !== undefined) {
    return known;
  }

  walk.collected.set(node, byPath);

  // A node that reaches itself at the same path adds nothing.
  byPath.set(key, []);

  const found = collectNodeSlots(node, value, path, walk);

  byPath.set(key, found);

  return found;
}

function collectNodeSlots(
  node: SchemaNode,
  value: unknown,
  path: ValuePath,
  walk: Walk,
): readonly FieldSlot[] {
  if (node['field'] === walk.shownItem) {
    return [{ path, value, subjectTypes: pickSubjectTypes(node) }];
  }

  // A part that may not apply counts only for text nixie didn't write, as any branch does.
  const parts = collectValueParts(node, value).filter(
    (part) => !part.isName && (part.isSure || walk.union === 'any-branch'),
  );

  return [
    ...collectUnionSlots(node, value, path, walk),
    ...parts.flatMap((part) =>
      collectSlots(part.schema, part.value, [...path, ...part.path], walk),
    ),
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
): readonly FieldSlot[] {
  const matching = [...pickBranches(node, 'anyOf'), ...pickBranches(node, 'oneOf')].filter(
    (branch) => isMatchingNode(branch, value, walk.match),
  );

  const found = matching.map((branch) => collectSlots(branch, value, path, walk));

  if (walk.union === 'any-branch') {
    return found.flat();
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
  const byPath = new Map(
    slots.map((slot) => [JSON.stringify([slot.path, slot.subjectTypes]), slot]),
  );

  return [...byPath.values()];
}
