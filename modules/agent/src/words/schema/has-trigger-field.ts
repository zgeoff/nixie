import type { SchemaNode } from '../types.ts';
import { collectSchemaNodes } from './collect-schema-nodes.ts';

// Each turn asks about the schemas of every tool, and a schema never changes.
const answers = new WeakMap<SchemaNode, boolean>();

// Whether the schema has a field that takes a trigger, whose form changes as triggers come and go.
export function hasTriggerField(schema: SchemaNode): boolean {
  const known = answers.get(schema);

  if (known !== undefined) {
    return known;
  }

  const answer = collectSchemaNodes(schema).some((node) => node['field'] === 'trigger');

  answers.set(schema, answer);

  return answer;
}
