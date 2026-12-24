import { isRecord } from '@zgeoff/std';
import { resolveSchemaRef } from './resolve-schema-ref.ts';

// The node and each node its references lead to, which all describe the same value. References that
// name each other give false alone, which matches nothing.
export function listSchemaNodes(schema: unknown, root: unknown): readonly unknown[] {
  const nodes: unknown[] = [schema];

  const seen = new Set<string>();

  let node = schema;

  while (isRecord(node) && typeof node['$ref'] === 'string') {
    const ref = node['$ref'];

    if (seen.has(ref)) {
      return [false];
    }

    seen.add(ref);

    node = resolveSchemaRef(ref, root);

    nodes.push(node);
  }

  return nodes;
}
