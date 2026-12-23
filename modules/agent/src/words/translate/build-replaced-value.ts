import { isRecord } from '@zgeoff/std';
import type { ValuePath } from '../types.ts';

export interface Replacement {
  readonly path: ValuePath;
  readonly value: unknown;

  // The value names a key anew, and the path leads to what the key holds.
  readonly isName?: boolean;
}

// A copy of the value with each replacement written at its path.
export function buildReplacedValue(value: unknown, replacements: readonly Replacement[]): unknown {
  return buildCopy(value, [], buildReplacements(replacements));
}

function buildCopy(value: unknown, path: ValuePath, byPath: ReadonlyMap<string, unknown>): unknown {
  const key = buildKey(path, false);

  if (byPath.has(key)) {
    return byPath.get(key);
  }

  if (Array.isArray(value)) {
    return value.map((item: unknown, index) => buildCopy(item, [...path, index], byPath));
  }

  if (isRecord(value)) {
    const names = buildNames(value, path, byPath);

    return Object.fromEntries(
      Object.entries(value).map(([name, child]) => [
        names.get(name) ?? name,
        buildCopy(child, [...path, name], byPath),
      ]),
    );
  }

  return value;
}

function buildKey(path: ValuePath, isName: boolean): string {
  return JSON.stringify([path, isName]);
}

// The name of each key in the copy. Two keys never become one, which would drop what the first holds.
function buildNames(
  value: Readonly<Record<string, unknown>>,
  path: ValuePath,
  byPath: ReadonlyMap<string, unknown>,
): ReadonlyMap<string, string> {
  const taken = new Set(Object.keys(value));
  const names = new Map<string, string>();

  for (const name of Object.keys(value)) {
    const renamed = byPath.get(buildKey([...path, name], true));

    if (typeof renamed === 'string' && !taken.has(renamed)) {
      taken.add(renamed);
      names.set(name, renamed);
    }
  }

  return names;
}

function buildReplacements(replacements: readonly Replacement[]): ReadonlyMap<string, unknown> {
  return new Map(
    replacements.map((replacement) => [
      buildKey(replacement.path, replacement.isName === true),
      replacement.value,
    ]),
  );
}

// Where a part of the value sits in the copy, whose keys may have new names.
export function buildReplacedPath(
  value: unknown,
  path: ValuePath,
  replacements: readonly Replacement[],
): ValuePath {
  const byPath = buildReplacements(replacements);

  let node = value;

  return path.map((step, index) => {
    if (Array.isArray(node)) {
      node = node[Number(step)];
    } else if (isRecord(node)) {
      const names = buildNames(node, path.slice(0, index), byPath);

      node = node[step];

      return names.get(String(step)) ?? step;
    }

    return step;
  });
}
