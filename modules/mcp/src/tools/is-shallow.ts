import { MAX_DEPTH } from './constants.ts';

// Whether the value is no deeper than a form may be. One from outside can be deep enough to end the
// work of whoever reads it, because each step takes room on the stack.
export function isShallow(value: unknown): boolean {
  return isShallowFrom(value, 0);
}

function isShallowFrom(value: unknown, depth: number): boolean {
  if (typeof value !== 'object' || value === null) {
    return true;
  }

  return depth < MAX_DEPTH && Object.values(value).every((item) => isShallowFrom(item, depth + 1));
}
