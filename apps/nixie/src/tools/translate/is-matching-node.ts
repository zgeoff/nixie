import { isRecord } from '@zgeoff/std';
import type { SchemaNode } from '../types.ts';

// true when the value could be what the schema node describes: its type, const and enum, and each
// field it gives. A time, ID or subject field matches the text the model writes as well as the stored
// value.
export function isMatchingNode(node: unknown, value: unknown): boolean {
  if (!isRecord(node)) {
    return true;
  }

  if (node['meaning'] === 'time' || node['meaning'] === 'id') {
    return typeof value === 'string' || (node['meaning'] === 'time' && typeof value === 'number');
  }

  if (node['meaning'] === 'subject') {
    return typeof value === 'string' || isRecord(value);
  }

  return (
    isMatchingType(node['type'], value) &&
    isMatchingConstant(node, value) &&
    isMatchingFields(node, value) &&
    isMatchingUnion(node, value)
  );
}

function isMatchingType(type: unknown, value: unknown): boolean {
  if (type === undefined) {
    return true;
  }

  const types: readonly unknown[] = Array.isArray(type) ? type : [type];

  return types.some(
    (candidate) =>
      candidate === pickJSONType(value) || (candidate === 'number' && typeof value === 'number'),
  );
}

function pickJSONType(value: unknown): string {
  if (value === null) {
    return 'null';
  }

  if (Array.isArray(value)) {
    return 'array';
  }

  if (typeof value === 'number') {
    return Number.isInteger(value) ? 'integer' : 'number';
  }

  return typeof value;
}

function isMatchingConstant(node: SchemaNode, value: unknown): boolean {
  const options = node['enum'];

  if ('const' in node && node['const'] !== value) {
    return false;
  }

  return !Array.isArray(options) || options.includes(value);
}

function isMatchingFields(node: SchemaNode, value: unknown): boolean {
  const properties = node['properties'];

  if (!isRecord(properties) || !isRecord(value)) {
    return true;
  }

  const required: readonly unknown[] = Array.isArray(node['required']) ? node['required'] : [];
  const isClosed = node['additionalProperties'] === false;

  return (
    required.every((name) => typeof name === 'string' && name in value) &&
    (!isClosed || Object.keys(value).every((name) => name in properties)) &&
    Object.entries(properties).every(
      ([name, field]) => !(name in value) || isMatchingNode(field, value[name]),
    )
  );
}

function isMatchingUnion(node: SchemaNode, value: unknown): boolean {
  const branches = [node['anyOf'], node['oneOf']].flatMap((listed): readonly unknown[] =>
    Array.isArray(listed) ? listed : [],
  );

  return branches.length === 0 || branches.some((branch) => isMatchingNode(branch, value));
}
