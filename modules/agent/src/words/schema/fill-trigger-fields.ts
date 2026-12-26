import type { TriggerListing } from '@heynixie/threads';
import { isRecord } from '@zgeoff/std';
import type { SchemaNode } from '../types.ts';
import { collectSchemaNodes } from './collect-schema-nodes.ts';
import { DATA_KEYWORDS, SCHEMA_MAP_KEYWORDS } from './constants.ts';
import { hasTriggerField } from './has-trigger-field.ts';

// The schema with each trigger field replaced by one branch per trigger that may be waited for now,
// and each match's named parts added under names the schema doesn't use yet. A time or an ID in a
// match keeps its field mark. With nothing to wait for, nothing changes.
export function fillTriggerFields(
  schema: SchemaNode,
  triggers: readonly TriggerListing[],
): SchemaNode {
  if (triggers.length === 0 || !hasTriggerField(schema)) {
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

  const isSelfHeld = collectSchemaNodes(trigger.match).some((node) => node['$ref'] === '#');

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
  if (node['field'] !== 'trigger') {
    return buildWalkedNode(node, (value) => fillValue(value, triggers));
  }

  return hasOwnFields(node)
    ? buildMarkedMatch(node, triggers)
    : buildTriggerBranches(node, triggers);
}

function fillValue(value: unknown, triggers: readonly TriggerListing[]): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => fillValue(item, triggers));
  }

  return isRecord(value) ? fillNode(value, triggers) : value;
}

// Whether the trigger field holds more than the trigger, as one in a list of triggers does.
function hasOwnFields(node: SchemaNode): boolean {
  const properties = isRecord(node['properties']) ? node['properties'] : {};

  return Object.keys(properties).some((name) => name !== 'on' && name !== 'match');
}

// The node as it is, whichever trigger it holds, and beside it the match of each trigger, open to the
// node's other fields.
function buildMarkedMatch(node: SchemaNode, triggers: readonly TriggerListing[]): SchemaNode {
  const { field: _field, ...rest } = node;

  return {
    ...rest,

    // Under allOf, because a form shows a choice in place of the fields beside it.
    allOf: [
      {
        anyOf: triggers.map((trigger) => ({
          type: 'object',
          properties: { on: { const: trigger.on }, match: trigger.match },
          required: ['on', 'match'],
        })),
      },
    ],
  };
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
