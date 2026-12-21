import { isRecord } from '@zgeoff/std';
import type { SchemaNode, TriggerListing } from '../types.ts';

// The schema with each trigger field replaced by one branch for each trigger that may be waited for
// now, and each match's named parts beside the schema's own. A time or an ID in a match keeps its
// field mark, so the surface translates it as any other. With nothing to wait for, nothing changes.
export function fillTriggerFields(
  schema: SchemaNode,
  triggers: readonly TriggerListing[],
): SchemaNode {
  if (triggers.length === 0 || !collectNodes(schema).some((node) => node['field'] === 'trigger')) {
    return schema;
  }

  const moved = triggers.map((trigger) => moveMatch(trigger));

  const filled = fillNode(
    schema,
    moved.map((one) => one.listing),
  );

  const parts = moved.flatMap((one) => one.parts);

  return parts.length === 0
    ? filled
    : {
        ...filled,
        $defs: {
          ...(isRecord(filled['$defs']) ? filled['$defs'] : {}),
          ...Object.fromEntries(parts),
        },
      };
}

// Keywords whose value is data a value may hold, never a schema, so nothing under them is a field.
const DATA_KEYWORDS: ReadonlySet<string> = new Set(['const', 'enum', 'default', 'examples']);

// Every schema node in the value, the value's own included.
function collectNodes(value: unknown): readonly SchemaNode[] {
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) => collectNodes(item));
  }

  if (!isRecord(value)) {
    return [];
  }

  return [
    value,
    ...Object.entries(value).flatMap(([key, child]) =>
      DATA_KEYWORDS.has(key) ? [] : collectNodes(child),
    ),
  ];
}

interface MovedMatch {
  readonly listing: TriggerListing;
  readonly parts: readonly (readonly [string, SchemaNode])[];
}

const PARTS_PREFIX = '#/$defs/';

// The trigger with its match's references renamed to where its parts go in the outer schema, and
// those parts: each named part, and the match itself when a reference names its root.
function moveMatch(trigger: TriggerListing): MovedMatch {
  const name = `trigger:${trigger.on}`;
  const { $defs: named, ...body } = trigger.match;

  const rename = (ref: string): string => {
    if (ref === '#') {
      return `${PARTS_PREFIX}${name}`;
    }

    return ref.startsWith(PARTS_PREFIX)
      ? `${PARTS_PREFIX}${name}:${ref.slice(PARTS_PREFIX.length)}`
      : ref;
  };

  const match = renameNode(body, rename);
  const namedSchemas = isRecord(named) ? named : {};

  const namedParts = Object.entries(namedSchemas).flatMap(
    ([part, schema]): [string, SchemaNode][] =>
      isRecord(schema) ? [[`${name}:${part}`, renameNode(schema, rename)]] : [],
  );

  const isSelfHeld = collectNodes(trigger.match).some((node) => node['$ref'] === '#');

  return {
    listing: { ...trigger, match },
    parts: isSelfHeld ? [[name, match], ...namedParts] : namedParts,
  };
}

function renameNode(node: SchemaNode, rename: (ref: string) => string): SchemaNode {
  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => {
      if (key === '$ref' && typeof value === 'string') {
        return [key, rename(value)];
      }

      return [key, DATA_KEYWORDS.has(key) ? value : renameValue(value, rename)];
    }),
  );
}

function renameValue(value: unknown, rename: (ref: string) => string): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => renameValue(item, rename));
  }

  return isRecord(value) ? renameNode(value, rename) : value;
}

function fillNode(node: SchemaNode, triggers: readonly TriggerListing[]): SchemaNode {
  if (node['field'] === 'trigger') {
    return buildTriggerBranches(node, triggers);
  }

  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [
      key,
      DATA_KEYWORDS.has(key) ? value : fillValue(value, triggers),
    ]),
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
