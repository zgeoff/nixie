import type { JsonValue } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { SchemaNode } from '../../words/types.ts';
import { findReferredSchema } from '../schema/find-referred-schema.ts';
import type { SchemaPlace } from '../schema/find-referred-schema.ts';
import { listSchemaBranches } from '../schema/list-schema-branches.ts';

// An input with each field that the schema requires, so the model sees how one is written. A text
// or an ID in it is a stand-in.
export function buildFormExample(node: SchemaNode, place: SchemaPlace): JsonValue {
  const opened = findReferredSchema(node, place);

  if (opened === null) {
    return null;
  }

  const schema = opened.node;
  const marked = pickMarkedExample(schema);

  if (marked !== null) {
    return marked;
  }

  const listed = schema['enum'];
  const options: readonly unknown[] = Array.isArray(listed) ? listed : [schema['const']];
  const [option] = options;

  if (typeof option === 'string' || typeof option === 'number' || typeof option === 'boolean') {
    return option;
  }

  const [branch] = listSchemaBranches(schema);

  return branch === undefined
    ? buildPlainExample(schema, opened.place)
    : buildFormExample(branch, opened.place);
}

function pickMarkedExample(schema: SchemaNode): string | null {
  return match(schema['field'])
    .with('time', () => '2027-01-01T09:00')
    .with('id', 'subject', 'file', () => '<ID>')
    .otherwise(() => null);
}

function buildPlainExample(schema: SchemaNode, place: SchemaPlace): JsonValue {
  return match(schema['type'])
    .returnType<JsonValue>()
    .with('string', () => buildText(schema))
    .with('integer', 'number', () => pickNumber(schema))
    .with('boolean', () => true)
    .with('array', () => buildList(schema, place))
    .with('object', () => buildObjectExample(schema, place))
    .otherwise(() => null);
}

// A server may bring a schema with any bound, so an example stops growing here.
const MAX_TEXT_LENGTH = 100;

function buildText(schema: SchemaNode): string {
  const text = 'text'.padEnd(pickCount(schema['minLength'], 0, MAX_TEXT_LENGTH), ' text');

  return text.slice(0, pickCount(schema['maxLength'], text.length, MAX_TEXT_LENGTH));
}

function pickCount(bound: unknown, unbounded: number, most: number): number {
  return typeof bound === 'number' ? Math.min(bound, most) : unbounded;
}

function pickNumber(schema: SchemaNode): number {
  const minimum = schema['minimum'];

  return typeof minimum === 'number' && minimum !== Number.MIN_SAFE_INTEGER ? minimum : 1;
}

const MAX_ITEMS = 5;

function buildList(schema: SchemaNode, place: SchemaPlace): JsonValue {
  const length = Math.min(
    Math.max(1, pickCount(schema['minItems'], 0, MAX_ITEMS)),
    pickCount(schema['maxItems'], MAX_ITEMS, MAX_ITEMS),
  );

  if (!isRecord(schema['items']) || length === 0) {
    return [];
  }

  const item = buildFormExample(schema['items'], place);

  return Array.from({ length }, () => item);
}

function buildObjectExample(schema: SchemaNode, place: SchemaPlace): JsonValue {
  const properties = isRecord(schema['properties']) ? schema['properties'] : {};
  const listed = schema['required'];
  const required: readonly unknown[] = Array.isArray(listed) ? listed : [];

  return Object.fromEntries(
    Object.entries(properties).flatMap(([name, field]): [string, JsonValue][] =>
      required.includes(name) && isRecord(field) ? [[name, buildFormExample(field, place)]] : [],
    ),
  );
}
