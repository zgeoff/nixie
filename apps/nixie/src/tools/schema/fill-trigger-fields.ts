import { isRecord } from '@zgeoff/std';
import type { SchemaNode, TriggerListing } from '../types.ts';

// The schema with each trigger field replaced by one branch for each trigger that may be waited for
// now. A time or an ID in a match keeps its field mark, so the surface translates it as any other.
// With nothing to wait for, the schema stays as it is.
export function fillTriggerFields(
  schema: SchemaNode,
  triggers: readonly TriggerListing[],
): SchemaNode {
  return triggers.length === 0 ? schema : fillNode(schema, triggers);
}

function fillNode(node: SchemaNode, triggers: readonly TriggerListing[]): SchemaNode {
  if (node['field'] === 'trigger') {
    return buildTriggerBranches(node, triggers);
  }

  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, fillValue(value, triggers)]),
  );
}

function buildTriggerBranches(node: SchemaNode, triggers: readonly TriggerListing[]): SchemaNode {
  const description = node['description'];

  return {
    ...(typeof description === 'string' ? { description } : {}),
    anyOf: triggers.map((trigger) => ({
      type: 'object',
      description: trigger.description,
      properties: { on: { const: trigger.on }, match: trigger.match },
      required: ['on', 'match'],
      additionalProperties: false,
    })),
  };
}

function fillValue(value: unknown, triggers: readonly TriggerListing[]): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => fillValue(item, triggers));
  }

  return isRecord(value) ? fillNode(value, triggers) : value;
}
