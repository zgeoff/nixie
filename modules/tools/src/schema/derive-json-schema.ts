import { z } from 'zod';
import type { JsonSchema, ToolSchema } from '../types';

const derivations: Record<'input' | 'output', WeakMap<ToolSchema, JsonSchema>> = {
  input: new WeakMap(),
  output: new WeakMap(),
};

const jsonSchemaParser = z.record(z.string(), z.json());

// The JSON Schema that the model reads for a tool's schema. Each schema derives once, however many
// registries hold it. `io` picks the side that a default or a transform changes: a call's input, or
// a tool's result.
export function deriveJSONSchema(schema: ToolSchema, io: 'input' | 'output'): JsonSchema {
  const known = derivations[io].get(schema);

  if (known !== undefined) {
    return known;
  }

  const written = z.toJSONSchema(schema, {
    io,
    target: 'draft-2020-12',
    override: (context) => {
      trimDerivedKeywords(context.jsonSchema);
    },
  });

  // the draft names the dialect, which the model needs no word of
  const { $schema: _draft, ...derived } = jsonSchemaParser.parse(structuredClone(written));

  derivations[io].set(schema, derived);

  return derived;
}

// Zod writes keywords that say what the schema already says: the bounds of a safe integer, the
// string type of every object key, an open object's empty properties and the items of an array of
// anything. The model reads the schema, so each one stays out.
function trimDerivedKeywords(node: Record<string, unknown>): void {
  mergeNullableBranch(node);

  if (node['type'] === 'integer') {
    trimSafeBounds(node);
  }

  const names = node['propertyNames'];

  if (typeof names === 'object' && names !== null && Object.keys(names).join(',') === 'type') {
    delete node['propertyNames'];
  }

  if (isEmptyObject(node['items'])) {
    delete node['items'];
  }

  if (isEmptyObject(node['additionalProperties'])) {
    delete node['additionalProperties'];

    if (isEmptyObject(node['properties'])) {
      delete node['properties'];
    }
  }
}

// What `.nullable()` writes, an anyOf of a schema and null, becomes the schema with a list of
// types: `{ type: ['string', 'null'], ... }`.
function mergeNullableBranch(node: Record<string, unknown>): void {
  const branches = node['anyOf'];

  if (!Array.isArray(branches) || branches.length !== 2 || !isNullBranch(branches[1])) {
    return;
  }

  const other: unknown = branches[0];

  if (typeof other !== 'object' || other === null || Array.isArray(other)) {
    return;
  }

  const type = Reflect.get(other, 'type');

  if (typeof type !== 'string') {
    return;
  }

  delete node['anyOf'];

  for (const [key, value] of Object.entries(other)) {
    node[key] = key === 'type' ? [type, 'null'] : value;
  }

  const values = node['enum'];

  if (Array.isArray(values)) {
    node['enum'] = [...values, null];
  }
}

function isNullBranch(branch: unknown): boolean {
  return (
    typeof branch === 'object' &&
    branch !== null &&
    Object.keys(branch).join(',') === 'type' &&
    Reflect.get(branch, 'type') === 'null'
  );
}

function trimSafeBounds(node: Record<string, unknown>): void {
  if (node['minimum'] === Number.MIN_SAFE_INTEGER) {
    delete node['minimum'];
  }

  if (node['maximum'] === Number.MAX_SAFE_INTEGER) {
    delete node['maximum'];
  }
}

function isEmptyObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null && Object.keys(value).length === 0;
}
