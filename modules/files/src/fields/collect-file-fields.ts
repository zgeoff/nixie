import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { RECORD_KEY_SOURCE, SOURCE_KEY } from './build-marked-schema.ts';
import type { MarkedSchema } from './build-marked-schema.ts';
import { isMatchingNode, pickTarget } from './is-matching-node.ts';

export interface FileField {
  readonly path: readonly (string | number)[];
  readonly fileID: string;
  readonly mediaTypes: readonly string[] | null;
  readonly maxBytes: number | null;
  readonly isShown: boolean;
}

// Each stored file a value names, by walking it beside the JSON Schema that marks its fields. Of a
// choice, only the first branch the value fits counts, as a parse takes it. A file under several
// fields at once is held to all of them.
export function collectFileFields(schema: MarkedSchema, value: unknown): readonly FileField[] {
  return collectMergedFields(collectFields(schema.root, value, [], schema));
}

// One field per path, with the tightest limit, the types every field there takes, and shown when
// any field shows it.
function collectMergedFields(found: readonly FileField[]): readonly FileField[] {
  const byPath = new Map<string, FileField>();

  for (const entry of found) {
    const key = JSON.stringify(entry.path);
    const known = byPath.get(key);

    const merged =
      known === undefined
        ? entry
        : {
            ...known,
            mediaTypes: pickSharedTypes(known.mediaTypes, entry.mediaTypes),
            maxBytes: pickLowerLimit(known.maxBytes, entry.maxBytes),
            isShown: known.isShown || entry.isShown,
          };

    byPath.set(key, merged);
  }

  return [...byPath.values()];
}

function pickSharedTypes(
  left: readonly string[] | null,
  right: readonly string[] | null,
): readonly string[] | null {
  if (left === null || right === null) {
    return left ?? right;
  }

  const shared = left.flatMap((one) =>
    right.flatMap((other) => {
      if (isCoveringType(one, other)) {
        return [other];
      }

      return isCoveringType(other, one) ? [one] : [];
    }),
  );

  return [...new Set(shared)];
}

function isCoveringType(type: string, other: string): boolean {
  return type === other || (type.endsWith('/*') && other.startsWith(type.slice(0, -1)));
}

function pickLowerLimit(left: number | null, right: number | null): number | null {
  return left === null || right === null ? (left ?? right) : Math.min(left, right);
}

function collectFields(
  schema: unknown,
  value: unknown,
  path: FileField['path'],
  marked: MarkedSchema,
): readonly FileField[] {
  const node = pickTarget(schema, marked.root);

  if (!isRecord(node) || value === undefined || value === null) {
    return [];
  }

  if (node['field'] === 'file') {
    return typeof value === 'string' ? [toFileField(node, value, path)] : [];
  }

  const chosen = findChosenBranch(node, value, marked);

  return [
    ...(chosen === undefined ? [] : collectFields(chosen, value, path, marked)),
    ...pickBranches(node, 'allOf').flatMap((branch) => collectFields(branch, value, path, marked)),
    ...collectChildren(node, value, path, marked),
  ];
}

function toFileField(
  schema: Readonly<Record<string, unknown>>,
  fileID: string,
  path: FileField['path'],
): FileField {
  const mediaTypes = schema['mediaTypes'];
  const maxBytes = schema['maxBytes'];

  return {
    path,
    fileID,
    mediaTypes: Array.isArray(mediaTypes)
      ? mediaTypes.filter((type) => typeof type === 'string')
      : null,
    maxBytes: typeof maxBytes === 'number' ? maxBytes : null,
    isShown: schema['isShown'] === true,
  };
}

// The first branch that fits and that a parse takes. The value is one a parse gave, which a branch
// that changes its input may not take again, so the first that fits stands when a parse takes none.
function findChosenBranch(
  node: Readonly<Record<string, unknown>>,
  value: unknown,
  marked: MarkedSchema,
): unknown {
  const fitting = [...pickBranches(node, 'anyOf'), ...pickBranches(node, 'oneOf')].filter(
    (branch) => isMatchingNode(branch, value, { root: marked.root, textMarks: [] }),
  );

  return fitting.find((branch) => isParsed(branch, value, marked)) ?? fitting[0];
}

function pickBranches(
  node: Readonly<Record<string, unknown>>,
  keyword: string,
): readonly unknown[] {
  const listed = node[keyword];

  return Array.isArray(listed) ? listed : [];
}

function isParsed(branch: unknown, value: unknown, marked: MarkedSchema): boolean {
  const target = pickTarget(branch, marked.root);
  const place = isRecord(target) ? target[SOURCE_KEY] : undefined;

  return isAcceptedBySource(place, value, marked);
}

function isAcceptedBySource(place: unknown, value: unknown, marked: MarkedSchema): boolean {
  const source = typeof place === 'number' ? marked.sources[place] : undefined;

  return source !== undefined && z.safeParse(source, value).success;
}

function collectChildren(
  schema: Readonly<Record<string, unknown>>,
  value: unknown,
  path: FileField['path'],
  marked: MarkedSchema,
): readonly FileField[] {
  if (Array.isArray(value)) {
    const places: readonly unknown[] = Array.isArray(schema['prefixItems'])
      ? schema['prefixItems']
      : [];

    return value.flatMap((item: unknown, index) =>
      collectFields(places[index] ?? schema['items'], item, [...path, index], marked),
    );
  }

  if (!isRecord(value)) {
    return [];
  }

  const properties = isRecord(schema['properties']) ? schema['properties'] : {};

  // Zod writes the same value schema under each pattern and drops the regex flags.
  const [patternValue] = isRecord(schema['patternProperties'])
    ? Object.values(schema['patternProperties'])
    : [];

  return Object.entries(value).flatMap(([name, child]) => {
    const recordValue =
      patternValue !== undefined && isAcceptedBySource(schema[RECORD_KEY_SOURCE], name, marked)
        ? patternValue
        : schema['additionalProperties'];

    const property = Object.hasOwn(properties, name) ? properties[name] : recordValue;

    return collectFields(property, child, [...path, name], marked);
  });
}
