import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { isMatchingNode } from './is-matching-node.ts';
import { pickTarget } from './pick-target.ts';

export type FieldMark =
  | {
      readonly kind: 'file';

      // The media types the field takes and its size limit, or null for any.
      readonly mediaTypes: readonly string[] | null;
      readonly maxBytes: number | null;

      // The model sees the picture at once.
      readonly isShown: boolean;
    }
  | { readonly kind: 'id'; readonly subjectType: string }

  // An empty list takes every type.
  | { readonly kind: 'subject'; readonly subjectTypes: readonly string[] }
  | {
      readonly kind: 'time' | 'trigger' | 'owner-text' | 'outside-text' | 'model-text' | 'limit';
    };

export interface MarkedValue {
  readonly path: readonly (string | number)[];
  readonly mark: FieldMark;
  readonly value: unknown;
}

// Each value that a field of the JSON Schema marks, by walking the value beside the schema. Of a
// choice, only the first branch the value fits counts, as a parse takes it. A value that several
// parts of the schema mark at once comes once for each.
export function collectMarkedValues(schema: unknown, value: unknown): readonly MarkedValue[] {
  return collectFrom(schema, value, [], schema);
}

function collectFrom(
  schema: unknown,
  value: unknown,
  path: MarkedValue['path'],
  root: unknown,
): readonly MarkedValue[] {
  const node = pickTarget(schema, root);

  if (!isRecord(node) || value === undefined || value === null) {
    return [];
  }

  const mark = pickMark(node);

  if (mark !== null) {
    return isMatchingNode(node, value, { root, textMarks: [] }) ? [{ path, mark, value }] : [];
  }

  const chosen = [...pickBranches(node, 'anyOf'), ...pickBranches(node, 'oneOf')].find((branch) =>
    isMatchingNode(branch, value, { root, textMarks: [] }),
  );

  return [
    ...(chosen === undefined ? [] : collectFrom(chosen, value, path, root)),
    ...pickBranches(node, 'allOf').flatMap((branch) => collectFrom(branch, value, path, root)),
    ...collectChildren(node, value, path, root),
  ];
}

// The mark a field put on the node, or null for a node with none.
function pickMark(node: Readonly<Record<string, unknown>>): FieldMark | null {
  return match(node['field'])
    .returnType<FieldMark | null>()
    .with('file', () => ({
      kind: 'file',
      mediaTypes: Array.isArray(node['mediaTypes']) ? pickTexts(node['mediaTypes']) : null,
      maxBytes: typeof node['maxBytes'] === 'number' ? node['maxBytes'] : null,
      isShown: node['isShown'] === true,
    }))
    .with('id', () => ({
      kind: 'id',
      subjectType: typeof node['subjectType'] === 'string' ? node['subjectType'] : '',
    }))
    .with('subject', () => ({ kind: 'subject', subjectTypes: pickTexts(node['subjectTypes']) }))
    .with('time', 'trigger', 'owner-text', 'outside-text', 'model-text', 'limit', (kind) => ({
      kind,
    }))
    .otherwise(() => null);
}

function pickTexts(listed: unknown): readonly string[] {
  return Array.isArray(listed) ? listed.filter((entry) => typeof entry === 'string') : [];
}

function pickBranches(
  node: Readonly<Record<string, unknown>>,
  keyword: string,
): readonly unknown[] {
  const listed = node[keyword];

  return Array.isArray(listed) ? listed : [];
}

function collectChildren(
  schema: Readonly<Record<string, unknown>>,
  value: unknown,
  path: MarkedValue['path'],
  root: unknown,
): readonly MarkedValue[] {
  if (Array.isArray(value)) {
    const places = pickBranches(schema, 'prefixItems');

    return value.flatMap((item: unknown, index) =>
      collectFrom(places[index] ?? schema['items'], item, [...path, index], root),
    );
  }

  if (!isRecord(value)) {
    return [];
  }

  const properties = isRecord(schema['properties']) ? schema['properties'] : {};

  return Object.entries(value).flatMap(([name, child]) =>
    collectFrom(properties[name] ?? schema['additionalProperties'], child, [...path, name], root),
  );
}
