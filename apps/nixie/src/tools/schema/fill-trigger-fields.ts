import { isRecord } from '@zgeoff/std';
import type { SchemaNode, TriggerListing } from '../types.ts';

// The schema with each trigger field replaced by one branch per trigger that may be waited for now,
// and each match's named parts added under names the schema doesn't use yet. A time or an ID in a
// match keeps its field mark. With nothing to wait for, nothing changes.
export function fillTriggerFields(
  schema: SchemaNode,
  triggers: readonly TriggerListing[],
): SchemaNode {
  if (triggers.length === 0 || !collectNodes(schema).some((node) => node['field'] === 'trigger')) {
    return schema;
  }

  const ownParts = isRecord(schema['$defs']) ? schema['$defs'] : {};
  const moved = moveMatches(triggers, new Set(Object.keys(ownParts)));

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

// Every schema node in the value, the value's own included.
function collectNodes(value: unknown): readonly SchemaNode[] {
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) => collectNodes(item));
  }

  if (!isRecord(value)) {
    return [];
  }

  return [value, ...collectChildValues(value).flatMap((child) => collectNodes(child))];
}

// Keywords whose value is data a value may hold, never a schema, so nothing under them is a field.
const DATA_KEYWORDS: ReadonlySet<string> = new Set(['const', 'enum', 'default', 'examples']);

// Keywords whose value maps names to schemas, so a name under them is never a keyword.
const SCHEMA_MAP_KEYWORDS: ReadonlySet<string> = new Set([
  'properties',
  'patternProperties',
  '$defs',
  'definitions',
  'dependentSchemas',
]);

// The values under a schema node that may hold schemas: each schema a name maps to, and each other
// keyword's value, but never the data under a data keyword.
function collectChildValues(node: SchemaNode): readonly unknown[] {
  return Object.entries(node).flatMap(([key, child]): unknown[] => {
    if (DATA_KEYWORDS.has(key)) {
      return [];
    }

    return SCHEMA_MAP_KEYWORDS.has(key) && isRecord(child) ? Object.values(child) : [child];
  });
}

interface MovedMatch {
  readonly listing: TriggerListing;
  readonly parts: readonly (readonly [string, SchemaNode])[];
}

// Each trigger's match moved under names that neither taken nor an earlier trigger's parts hold.
function moveMatches(
  triggers: readonly TriggerListing[],
  taken: ReadonlySet<string>,
): readonly MovedMatch[] {
  const [first, ...rest] = triggers;

  if (first === undefined) {
    return [];
  }

  const moved = moveMatch(first, taken);

  return [moved, ...moveMatches(rest, new Set([...taken, ...moved.parts.map(([name]) => name)]))];
}

// The trigger's match moved under the first name whose parts take no name in taken: trigger:<on>,
// then trigger-2:<on>, trigger-3:<on> and on.
function moveMatch(trigger: TriggerListing, taken: ReadonlySet<string>, attempt = 1): MovedMatch {
  const name = attempt === 1 ? `trigger:${trigger.on}` : `trigger-${attempt}:${trigger.on}`;
  const moved = moveMatchAs(trigger, name);

  return moved.parts.some(([part]) => taken.has(part))
    ? moveMatch(trigger, taken, attempt + 1)
    : moved;
}

const PARTS_PREFIX = '#/$defs/';

// The trigger with its match's references renamed to where its parts go in the outer schema, and
// those parts: each named part, and the match itself when a reference names its root.
function moveMatchAs(trigger: TriggerListing, name: string): MovedMatch {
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
  const walked = buildWalkedNode(node, (value) => renameValue(value, rename));
  const ref = node['$ref'];

  return typeof ref === 'string' ? { ...walked, $ref: rename(ref) } : walked;
}

// The node with each schema a name maps to, and each other keyword's value, replaced by what walk
// returns for it. The data under a data keyword stays as it is.
function buildWalkedNode(node: SchemaNode, walk: (value: unknown) => unknown): SchemaNode {
  return Object.fromEntries(
    Object.entries(node).map(([key, child]) => {
      if (DATA_KEYWORDS.has(key)) {
        return [key, child];
      }

      return [
        key,
        SCHEMA_MAP_KEYWORDS.has(key) && isRecord(child)
          ? Object.fromEntries(Object.entries(child).map(([name, schema]) => [name, walk(schema)]))
          : walk(child),
      ];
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

  return buildWalkedNode(node, (value) => fillValue(value, triggers));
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
