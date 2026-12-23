import type { SchemaNode } from '@heynixie/agent';
import { collectSchemaNodes } from './collect-schema-nodes.ts';

// Whether the schema has a field that takes a trigger, whose form changes as triggers come and go.
export function hasTriggerField(schema: SchemaNode): boolean {
  return collectSchemaNodes(schema).some((node) => node['field'] === 'trigger');
}
