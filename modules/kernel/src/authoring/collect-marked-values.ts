import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { UNSEEN_KEYWORD } from '../constants.ts';
import { collectValueParts, pickList } from './collect-value-parts.ts';
import { getSchemaFit } from './get-schema-fit.ts';
import type { SchemaMatch } from './get-schema-fit.ts';
import { linkedFieldSchemas } from './linked-field-schemas.ts';
import { listSchemaNodes } from './list-schema-nodes.ts';
import type { SchemaNode } from './types.ts';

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

  // False when the parser may have taken the value by a part of the schema that doesn't mark it.
  readonly isSure: boolean;

  // The value is the name of a key, and the path leads to what the key holds.
  readonly isName: boolean;
}

export interface WalkOptions {
  // The marks whose fields also take text, as in what a model writes.
  readonly textMarks?: readonly string[];

  // Also takes each branch after the first that the value surely fits, for a value that a parser
  // changed, which doesn't show the branch the parser took.
  readonly isEveryBranch?: boolean;
}

// Each value that a field of the JSON Schema marks, by walking the value beside the schema. Of a
// choice, every branch up to the first that the value surely fits counts.
export function collectMarkedValues(
  schema: unknown,
  value: unknown,
  options: WalkOptions = {},
): readonly MarkedValue[] {
  const root = resolveFieldSchema(schema);
  const known = { pooled: new Map(), alone: new Map() };

  return collectFrom(root, value, {
    path: [],
    isSure: true,
    isName: false,
    match: { root, textMarks: options.textMarks ?? [], known },
    isEveryBranch: options.isEveryBranch === true,
    collected: new Map(),
  });
}

// What a listing shows says less than its field schema.
function resolveFieldSchema(schema: unknown): unknown {
  const isObject = typeof schema === 'object' && schema !== null;
  const build = isObject ? linkedFieldSchemas.get(schema) : undefined;

  return build === undefined ? schema : build();
}

interface Place extends Pick<MarkedValue, 'path' | 'isSure' | 'isName'> {
  readonly match: SchemaMatch;
  readonly isEveryBranch: boolean;

  // What each node gave at each place, because a schema may reach one node by many ways.
  readonly collected: Map<unknown, Map<string, readonly MarkedValue[]>>;
}

function collectFrom(schema: unknown, value: unknown, place: Place): readonly MarkedValue[] {
  if (value === undefined || value === null) {
    return [];
  }

  const found = listSchemaNodes(schema, place.match.root).flatMap((node) =>
    isRecord(node) ? collectOnce(node, value, place) : [],
  );

  return collectDistinct(found);
}

function collectOnce(node: SchemaNode, value: unknown, place: Place): readonly MarkedValue[] {
  const byPlace = place.collected.get(node) ?? new Map<string, readonly MarkedValue[]>();
  const isPooled = place.match.isPooled === true;
  const key = JSON.stringify([place.path, place.isSure, place.isName, isPooled]);
  const known = byPlace.get(key);

  if (known !== undefined) {
    return known;
  }

  place.collected.set(node, byPlace);

  // A node that reaches itself at the same place adds nothing.
  byPlace.set(key, []);

  const found = collectFromNode(node, value, place);

  byPlace.set(key, found);

  return found;
}

function collectFromNode(node: SchemaNode, value: unknown, place: Place): readonly MarkedValue[] {
  const mark = pickMark(node);

  // The value may be what the parser changes, or what it never checks.
  const isKept = node[UNSEEN_KEYWORD] !== 'anything';
  const isMarked = mark !== null && getSchemaFit(node, value, place.match) !== 'no';

  return [
    ...(isMarked
      ? [{ path: place.path, mark, value, isSure: place.isSure, isName: place.isName }]
      : []),
    ...collectFromChoice(pickList(node, 'anyOf'), value, place),
    ...collectFromChoice(pickList(node, 'oneOf'), value, place),
    ...collectValueParts(node, value).flatMap((part) =>
      collectFrom(part.schema, part.value, {
        ...place,
        path: [...place.path, ...part.path],
        isSure: place.isSure && part.isSure && isKept,
        isName: place.isName || part.isName,
        match: { ...place.match, isPooled: part.isPooled },
      }),
    ),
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

// A mark is sure when every branch that the parser may take has it.
function collectFromChoice(
  branches: readonly unknown[],
  value: unknown,
  place: Place,
): readonly MarkedValue[] {
  const fitting = branches
    .map((branch) => ({ branch, fit: getSchemaFit(branch, value, place.match) }))
    .filter((entry) => entry.fit !== 'no');

  const sureAt = fitting.findIndex((entry) => entry.fit === 'yes');
  const open = sureAt === -1 ? fitting : fitting.slice(0, sureAt + 1);
  const found = open.map((entry) => collectFrom(entry.branch, value, place));

  const foundKeys = found.map(
    (marks) => new Set(marks.filter((entry) => entry.isSure).map((entry) => buildMarkKey(entry))),
  );

  const taken = found.flat().map((entry) => {
    const isEverywhere = foundKeys.every((keys) => keys.has(buildMarkKey(entry)));

    return {
      path: entry.path,
      mark: entry.mark,
      value: entry.value,
      isSure: entry.isSure && isEverywhere,
      isName: entry.isName,
    };
  });

  const later = place.isEveryBranch ? fitting.slice(open.length) : [];

  return [
    ...taken,
    ...later.flatMap((entry) => collectFrom(entry.branch, value, { ...place, isSure: false })),
  ];
}

function buildMarkKey(entry: MarkedValue): string {
  return JSON.stringify([entry.path, entry.mark.kind, entry.isName]);
}

// The same mark at the same place once, and sure when any way to it is.
function collectDistinct(found: readonly MarkedValue[]): readonly MarkedValue[] {
  const byKey = new Map<string, MarkedValue>();

  for (const entry of found) {
    const key = JSON.stringify([entry.path, entry.mark, entry.isName]);

    if (entry.isSure || !byKey.has(key)) {
      byKey.set(key, entry);
    }
  }

  return [...byKey.values()];
}
