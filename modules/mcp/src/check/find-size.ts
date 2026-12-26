import { countCodePoints } from './count-code-points.ts';

// The length in code points of the string, or in items of the array, at a path of a value. A path
// that leads to anything else has no size.
export function findSize(value: unknown, segments: readonly string[]): number | null {
  let node = value;

  for (const segment of segments) {
    if (Array.isArray(node)) {
      node = node[Number(segment)];
    } else if (typeof node === 'object' && node !== null) {
      node = new Map(Object.entries(node)).get(segment);
    } else {
      return null;
    }
  }

  if (typeof node === 'string') {
    return countCodePoints(node);
  }

  return Array.isArray(node) ? node.length : null;
}
