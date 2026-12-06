import {
  format,
  ignoredKeyword,
  schemaArrayKeyword,
  schemaKeyword,
  schemaMapKeyword,
} from '@cfworker/json-schema';
import type { Schema } from '@cfworker/json-schema';
import { findKeywordValueType } from './find-keyword-value-type';
import { installStringFormats } from './install-string-formats';
import { mapSubschemas } from './map-subschemas';

export interface PreparedSchema {
  schema: Schema | boolean;

  // Every node that holds a `$ref`, so a caller can check that each one resolves.
  refNodes: Schema[];
}

// Copies a schema into the form cfworker checks as a caller expects, sharing no node with it, so a
// second copy never meets the addresses the first left on its nodes. The copy keeps only keywords
// cfworker reads, and throws on a pattern or a type that cannot work.
export function buildPreparedSchema(schema: unknown): PreparedSchema {
  installStringFormats();

  const refNodes: Schema[] = [];

  return { schema: prepareSchema(schema, refNodes), refNodes };
}

function prepareSchema(node: unknown, refNodes: Schema[]): Schema | boolean {
  if (typeof node === 'boolean') {
    return node;
  }

  if (typeof node !== 'object' || node === null || Array.isArray(node)) {
    throw new Error('A schema must be an object or a boolean');
  }

  const mapped = mapSubschemas(node, (child) => prepareSchema(child, refNodes));

  if (mapped['nullable'] !== undefined && mapped['type'] === undefined) {
    throw new Error('"nullable" cannot be used without "type"');
  }

  const prepared: Schema = {};

  const entries = Object.entries(mapped).flatMap(([name, keyword]) =>
    toKeywordEntries(name, keyword, mapped),
  );

  for (const [name, keyword] of entries) {
    prepared[name] = keyword;
  }

  if (typeof prepared.$ref === 'string') {
    refNodes.push(prepared);
  }

  // A schema that holds both `$ref` and `$dynamicRef` must meet both, and cfworker reads one `$ref`.
  if (typeof mapped['$ref'] === 'string' && typeof mapped['$dynamicRef'] === 'string') {
    const dynamic: Schema = { $ref: mapped['$dynamicRef'] };

    refNodes.push(dynamic);

    prepared.allOf = [...(prepared.allOf ?? []), dynamic];
  }

  return prepared;
}

type Entry = readonly [string, unknown];

function toKeywordEntries(
  key: string,
  value: unknown,
  node: Readonly<Record<string, unknown>>,
): Entry[] {
  if (key === 'nullable') {
    return [];
  }

  if (key === 'type') {
    return [[key, toNullableType(value, node['nullable'] === true)]];
  }

  if (key === '$dynamicAnchor') {
    return typeof value === 'string' ? [['$anchor', value]] : [];
  }

  if (key === '$dynamicRef') {
    return node['$ref'] === undefined ? [['$ref', value]] : [];
  }

  if (key === 'format') {
    return typeof value === 'string' && !Object.hasOwn(format, value) ? [] : [[key, value]];
  }

  const wrongType = findKeywordValueType(key, value);

  if (wrongType !== null) {
    throw new Error(`${key} value must be ${wrongType}`);
  }

  if (key === 'pattern') {
    checkPattern(value);
  }

  if (key === 'patternProperties' && typeof value === 'object' && value !== null) {
    Object.keys(value).forEach((pattern) => checkPattern(pattern));
  }

  return isKeptKeyword(key, value) ? [[key, value]] : [];
}

const typeNames: ReadonlySet<unknown> = new Set([
  'array',
  'boolean',
  'integer',
  'null',
  'number',
  'object',
  'string',
]);

function toNullableType(type: unknown, isNullable: boolean): unknown {
  const types = Array.isArray(type) ? type : [type];

  for (const name of types) {
    if (!typeNames.has(name)) {
      throw new Error(`type must be a type name or a list of them: ${String(name)}`);
    }
  }

  if (!isNullable || types.includes('null')) {
    return type;
  }

  return [...types, 'null'];
}

function checkPattern(pattern: unknown): void {
  if (typeof pattern !== 'string') {
    return;
  }

  try {
    Reflect.construct(RegExp, [pattern, 'u']);
  } catch {
    throw new Error(`Invalid pattern "${pattern}"`);
  }
}

// An annotation that holds an object or an array, which cfworker does not read, would be taken for a
// schema by cfworker's walk of the schema, so the copy drops it.
function isKeptKeyword(key: string, value: unknown): boolean {
  return (
    typeof value !== 'object' ||
    value === null ||
    key === 'dependencies' ||
    Object.hasOwn(ignoredKeyword, key) ||
    Object.hasOwn(schemaKeyword, key) ||
    Object.hasOwn(schemaArrayKeyword, key) ||
    Object.hasOwn(schemaMapKeyword, key)
  );
}
