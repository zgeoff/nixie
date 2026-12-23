import { isRecord } from '@zgeoff/std';

// The value at a path of an input, or undefined when the path leads nowhere.
export function findValueAt(value: unknown, segments: readonly string[]): unknown {
  let node = value;

  for (const segment of segments) {
    if (Array.isArray(node)) {
      node = node[Number(segment)];
    } else if (isRecord(node)) {
      node = new Map(Object.entries(node)).get(segment);
    } else {
      return undefined;
    }
  }

  return node;
}
