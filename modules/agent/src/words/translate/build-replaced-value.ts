import { isRecord } from '@zgeoff/std';
import type { ValuePath } from '../types.ts';

export interface Replacement {
  readonly path: ValuePath;
  readonly value: unknown;
}

// A copy of the value with each replacement's string written at its path.
export function buildReplacedValue(value: unknown, replacements: readonly Replacement[]): unknown {
  const byPath = new Map(
    replacements.map((replacement) => [JSON.stringify(replacement.path), replacement.value]),
  );

  return buildCopy(value, [], byPath);
}

function buildCopy(value: unknown, path: ValuePath, byPath: ReadonlyMap<string, unknown>): unknown {
  const key = JSON.stringify(path);

  if (byPath.has(key)) {
    return byPath.get(key);
  }

  if (Array.isArray(value)) {
    return value.map((item: unknown, index) => buildCopy(item, [...path, index], byPath));
  }

  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, child]) => [
        name,
        buildCopy(child, [...path, name], byPath),
      ]),
    );
  }

  return value;
}
