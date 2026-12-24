import { isRecord } from '@zgeoff/std';
import type { SchemaNode } from './types.ts';

// A schema inside a node, with the part of the value it describes.
export interface ValuePart {
  readonly schema: unknown;
  readonly value: unknown;

  // from the node's value to the part's
  readonly path: readonly (string | number)[];

  // False when the schema may not apply, such as one under a pattern of keys.
  readonly isSure: boolean;

  // The part is the name of a key, and the path leads to what the key holds.
  readonly isName: boolean;

  // One of several parts of an allOf, where zod refuses a key only when every part does.
  readonly isPooled: boolean;
}

// Each schema directly inside a node that describes the value or a part of it. The branches of a
// choice are left out, because the parser takes one of them.
export function collectValueParts(node: SchemaNode, value: unknown): readonly ValuePart[] {
  const here = [
    ...pickList(node, 'allOf').map((schema) => buildPart(schema, value, { isPooled: true })),
    ...['if', 'then', 'else'].flatMap((keyword) => buildUnsure(node[keyword], value, [])),
    ...[node['dependentSchemas'], node['dependencies']]
      .flatMap((schemas) => (isRecord(schemas) ? Object.values(schemas) : []))
      .flatMap((schema) => buildUnsure(schema, value, [])),
  ];

  if (Array.isArray(value)) {
    return [...here, ...value.flatMap((item: unknown, index) => collectItem(node, item, index))];
  }

  return isRecord(value)
    ? [
        ...here,
        ...Object.entries(value).flatMap(([name, child]) => collectEntry(node, name, child)),
      ]
    : here;
}

export function pickList(node: SchemaNode, keyword: string): readonly unknown[] {
  const listed = node[keyword];

  return Array.isArray(listed) ? listed : [];
}

function buildPart(
  schema: unknown,
  value: unknown,
  rest: Partial<Omit<ValuePart, 'schema' | 'value'>> = {},
): ValuePart {
  return { schema, value, path: [], isSure: true, isName: false, isPooled: false, ...rest };
}

function buildUnsure(
  schema: unknown,
  value: unknown,
  path: ValuePart['path'],
): readonly ValuePart[] {
  return isRecord(schema) ? [buildPart(schema, value, { path, isSure: false })] : [];
}

// An older draft lists the leading items under items, and the rest under additionalItems.
function collectItem(node: SchemaNode, item: unknown, index: number): readonly ValuePart[] {
  const isOlder = Array.isArray(node['items']);
  const leading = isOlder ? pickList(node, 'items') : pickList(node, 'prefixItems');
  const rest = isOlder ? node['additionalItems'] : node['items'];
  const place = index < leading.length ? leading[index] : rest;

  return [
    ...(place === undefined || item === undefined
      ? []
      : [buildPart(place, item, { path: [index] })]),
    ...buildUnsure(node['contains'], item, [index]),
    ...buildUnsure(node['unevaluatedItems'], item, [index]),
  ];
}

function collectEntry(node: SchemaNode, name: string, child: unknown): readonly ValuePart[] {
  const path = [name];
  const names = node['propertyNames'];
  const named = names === undefined ? [] : [buildPart(names, name, { path, isName: true })];

  if (child === undefined) {
    return named;
  }

  const properties = isRecord(node['properties']) ? node['properties'] : {};
  const patterns = isRecord(node['patternProperties']) ? node['patternProperties'] : {};
  const isNamed = Object.hasOwn(properties, name);
  const others = node['additionalProperties'];

  // A pattern comes from whoever wrote the schema and may take forever to run, so nothing runs it.
  const isPatterned = Object.keys(patterns).length > 0;

  return [
    ...(isNamed ? [buildPart(properties[name], child, { path })] : []),
    ...(isNamed || others === undefined
      ? []
      : [buildPart(others, child, { path, isSure: !isPatterned })]),
    ...Object.values(patterns).flatMap((schema) => buildUnsure(schema, child, path)),
    ...(isNamed ? [] : buildUnsure(node['unevaluatedProperties'], child, path)),
    ...named,
  ];
}
