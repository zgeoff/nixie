import { isRecord } from '@zgeoff/std';

// The node a chain of references ends at, in the root's named parts or the root itself; any other
// node as it is. References that name each other end at false, which matches nothing.
export function pickTarget(schema: unknown, root: unknown): unknown {
  const parts = isRecord(root) && isRecord(root['$defs']) ? root['$defs'] : {};

  const seen = new Set<string>();

  let node = schema;

  while (isRecord(node) && typeof node['$ref'] === 'string') {
    const ref = node['$ref'];

    if (seen.has(ref)) {
      return false;
    }

    seen.add(ref);

    node = ref === '#' ? root : parts[ref.replace('#/$defs/', '')];
  }

  return node;
}
