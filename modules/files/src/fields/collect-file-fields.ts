import { isRecord } from '@zgeoff/std';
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
export function collectFileFields(schema: unknown, value: unknown): readonly FileField[] {
  return collectMergedFields(collectFields(schema, value, [], schema));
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
  root: unknown,
): readonly FileField[] {
  const node = pickTarget(schema, root);

  if (!isRecord(node) || value === undefined || value === null) {
    return [];
  }

  if (node['field'] === 'file') {
    return typeof value === 'string' ? [toFileField(node, value, path)] : [];
  }

  const chosen = [...pickBranches(node, 'anyOf'), ...pickBranches(node, 'oneOf')].find((branch) =>
    isMatchingNode(branch, value, { root, textMarks: [] }),
  );

  return [
    ...(chosen === undefined ? [] : collectFields(chosen, value, path, root)),
    ...pickBranches(node, 'allOf').flatMap((branch) => collectFields(branch, value, path, root)),
    ...collectChildren(node, value, path, root),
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
  path: FileField['path'],
  root: unknown,
): readonly FileField[] {
  if (Array.isArray(value)) {
    const places: readonly unknown[] = Array.isArray(schema['prefixItems'])
      ? schema['prefixItems']
      : [];

    return value.flatMap((item: unknown, index) =>
      collectFields(places[index] ?? schema['items'], item, [...path, index], root),
    );
  }

  if (!isRecord(value)) {
    return [];
  }

  const properties = isRecord(schema['properties']) ? schema['properties'] : {};

  return Object.entries(value).flatMap(([name, child]) =>
    collectFields(properties[name] ?? schema['additionalProperties'], child, [...path, name], root),
  );
}
