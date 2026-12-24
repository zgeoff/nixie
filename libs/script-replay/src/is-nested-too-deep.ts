import { NESTING_LIMIT } from './constants.ts';

// Whether a value that a script gave nests past the limit. It walks one level at a time, so no value is
// too deep for it.
export function isNestedTooDeep(value: unknown): boolean {
  let level: readonly unknown[] = [value];

  for (let depth = 0; depth <= NESTING_LIMIT; depth += 1) {
    level = level.flatMap((one): readonly unknown[] =>
      typeof one === 'object' && one !== null ? Object.values(one) : [],
    );

    if (level.length === 0) {
      return false;
    }
  }

  return true;
}
