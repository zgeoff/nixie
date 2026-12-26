import type { Schema } from '@cfworker/json-schema';

// cfworker's dereference stores the address that a node's `$ref` resolves to on the node, under
// this key.
const absoluteRefKey = '__absolute_ref__';

// Returns the key in a lookup that `dereference` built for the `$ref` of a node, or undefined when
// the node holds no `$ref`.
export function findRefTarget(node: Schema): string | undefined {
  return node[absoluteRefKey] ?? node.$ref;
}
