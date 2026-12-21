import { isRecord } from '@zgeoff/std';

export interface SchemaMatch {
  // the whole schema, which each reference names a part of
  readonly root: unknown;

  // the field marks that also take text, such as a short ID the model writes for a stored value
  readonly textMarks: readonly string[];
}

// true when the value could be what the schema node describes, following references into the root.
// The schema false matches nothing.
export function isMatchingNode(schema: unknown, value: unknown, match: SchemaMatch): boolean {
  const node = pickTarget(schema, match.root);

  if (!isRecord(node)) {
    return node !== false;
  }

  if (typeof value === 'string' && match.textMarks.some((mark) => node['field'] === mark)) {
    return true;
  }

  return (
    isMatchingType(node['type'], value) &&
    isMatchingConstant(node, value) &&
    isMatchingFields(node, value, match) &&
    isMatchingItems(node, value, match) &&
    isMatchingBranches(node, value, match)
  );
}

// The node a reference names, in the root's named parts or the root itself; any other node as it is.
export function pickTarget(schema: unknown, root: unknown): unknown {
  if (!isRecord(schema) || typeof schema['$ref'] !== 'string') {
    return schema;
  }

  const ref = schema['$ref'];
  const parts = isRecord(root) && isRecord(root['$defs']) ? root['$defs'] : {};

  return ref === '#' ? root : parts[ref.replace('#/$defs/', '')];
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

function isMatchingConstant(node: Readonly<Record<string, unknown>>, value: unknown): boolean {
  const options = node['enum'];

  if ('const' in node && node['const'] !== value) {
    return false;
  }

  return !Array.isArray(options) || options.includes(value);
}

function isMatchingFields(
  node: Readonly<Record<string, unknown>>,
  value: unknown,
  match: SchemaMatch,
): boolean {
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
      ([name, field]) => !(name in value) || isMatchingNode(field, value[name], match),
    )
  );
}

function isMatchingItems(
  node: Readonly<Record<string, unknown>>,
  value: unknown,
  match: SchemaMatch,
): boolean {
  if (!Array.isArray(value)) {
    return true;
  }

  const places: readonly unknown[] = Array.isArray(node['prefixItems']) ? node['prefixItems'] : [];
  const minItems = node['minItems'];
  const maxItems = node['maxItems'];

  return (
    (typeof minItems !== 'number' || value.length >= minItems) &&
    (typeof maxItems !== 'number' || value.length <= maxItems) &&
    value.every((item: unknown, index) => {
      const place = index < places.length ? places[index] : node['items'];

      return isMatchingNode(place, item, match);
    })
  );
}

function isMatchingBranches(
  node: Readonly<Record<string, unknown>>,
  value: unknown,
  match: SchemaMatch,
): boolean {
  const choices = [node['anyOf'], node['oneOf']].flatMap((listed): readonly unknown[] =>
    Array.isArray(listed) ? listed : [],
  );

  const parts: readonly unknown[] = Array.isArray(node['allOf']) ? node['allOf'] : [];

  return (
    (choices.length === 0 || choices.some((branch) => isMatchingNode(branch, value, match))) &&
    parts.every((part) => isMatchingNode(part, value, match))
  );
}
