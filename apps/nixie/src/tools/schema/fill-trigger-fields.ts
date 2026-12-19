import type { TriggerListing } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';
import type { SchemaNode } from '../types.ts';

// The schema with each trigger field replaced by what may be waited for now: one branch for each
// trigger, with its name, when it fires and what it can match.
export function fillTriggerFields(
  schema: SchemaNode,
  triggers: readonly TriggerListing[],
): SchemaNode {
  return Object.fromEntries(
    Object.entries(schema).map(([key, value]) => [key, fillValue(value, triggers)]),
  );
}

function fillValue(value: unknown, triggers: readonly TriggerListing[]): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => fillValue(item, triggers));
  }

  if (!isRecord(value)) {
    return value;
  }

  // With nothing to wait for, the field stays as it is, and the operation says so.
  if (value['meaning'] !== 'trigger' || triggers.length === 0) {
    return fillTriggerFields(value, triggers);
  }

  return {
    ...(typeof value['description'] === 'string' ? { description: value['description'] } : {}),
    anyOf: triggers.map((trigger) => ({
      type: 'object',
      description: trigger.description,
      properties: { on: { const: trigger.on }, match: trigger.match },
      required: isRecord(trigger.match) && hasRequired(trigger.match) ? ['on', 'match'] : ['on'],
      additionalProperties: false,
    })),
  };
}

function hasRequired(match: SchemaNode): boolean {
  return Array.isArray(match['required']) && match['required'].length > 0;
}
