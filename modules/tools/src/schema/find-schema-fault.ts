import {
  format,
  ignoredKeyword,
  schemaArrayKeyword,
  schemaKeyword,
  schemaMapKeyword,
} from '@cfworker/json-schema';
import { findKeywordValueType } from './find-keyword-value-type';
import { installStringFormats } from './install-string-formats';
import { mapSubschemas } from './map-subschemas';

// A schema that holds a keyword nothing reads, or a format nothing checks, is a typo that every
// value passes. Returns the first such fault, or null.
export function findSchemaFault(schema: unknown): string | null {
  installStringFormats();

  return findFault(schema);
}

function findFault(schema: unknown): string | null {
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
    return null;
  }

  const node = new Map<string, unknown>(Object.entries(schema));

  const unknown = [...node.keys()].find((key) => !isKnownKeyword(key));

  if (unknown !== undefined) {
    return `the keyword "${unknown}", which no check reads`;
  }

  const misTyped = [...node].find(([key, value]) => findKeywordValueType(key, value) !== null);

  if (misTyped !== undefined) {
    return `the keyword "${misTyped[0]}", whose value must be ${findKeywordValueType(...misTyped)}`;
  }

  const name = node.get('format');

  if (typeof name === 'string' && !Object.hasOwn(format, name)) {
    return `the format "${name}", which no check reads`;
  }

  const children: unknown[] = [];

  mapSubschemas(Object.fromEntries(node), (child) => {
    children.push(child);

    return child;
  });

  for (const child of children) {
    const fault = findFault(child);

    if (fault !== null) {
      return fault;
    }
  }

  return null;
}

// These keywords either carry a check that cfworker makes, or annotate a schema and check nothing.
const otherKeywords: ReadonlySet<string> = new Set([
  '$dynamicAnchor',
  '$dynamicRef',
  '$recursiveAnchor',
  '$recursiveRef',
  'contentEncoding',
  'contentMediaType',
  'dependencies',
  'deprecated',
  'description',
  'examples',
  'maxContains',
  'minContains',
  'nullable',
  'readOnly',
  'title',
  'writeOnly',
]);

function isKnownKeyword(key: string): boolean {
  return (
    otherKeywords.has(key) ||
    Object.hasOwn(ignoredKeyword, key) ||
    Object.hasOwn(schemaKeyword, key) ||
    Object.hasOwn(schemaArrayKeyword, key) ||
    Object.hasOwn(schemaMapKeyword, key)
  );
}
