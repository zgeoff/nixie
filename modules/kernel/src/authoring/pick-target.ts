import { listSchemaNodes } from './list-schema-nodes.ts';

// The node a chain of references ends at, in the root's parts or the root itself; any other node as
// it is. References that name each other end at false, which matches nothing.
export function pickTarget(schema: unknown, root: unknown): unknown {
  return listSchemaNodes(schema, root).at(-1);
}
