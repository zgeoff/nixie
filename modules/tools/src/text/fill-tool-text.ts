import type { JSONObject, JSONValue } from '@heynixie/log/records';
import { templatePathPattern } from '@heynixie/wire/text';
import type { JsonToolDefinition } from '../types';

// Fills the `{{ path }}` variables of a tool's description and of each field description in its
// input schema. The output schema and a schema's data, such as a `const`, stay as written. A
// backslash before `{{` keeps the braces. A definition with no variable comes back unchanged.
export function fillToolText(
  definition: JsonToolDefinition,
  values: ReadonlyMap<string, string>,
): JsonToolDefinition {
  const description = fillText(definition.description, values, definition.name);
  const input = fillSchema(definition.input, values, definition.name);

  return description === definition.description && input === definition.input
    ? definition
    : { ...definition, description, input };
}

const variableOrEscape = new RegExp(`\\\\\\{\\{|${templatePathPattern.source}`, 'gu');

function fillText(text: string, values: ReadonlyMap<string, string>, tool: string): string {
  return text.replaceAll(variableOrEscape, (_match, inner: string | undefined) => {
    if (inner === undefined) {
      return '{{';
    }

    const path = inner.trim();
    const value = values.get(path);

    if (value === undefined) {
      throw new Error(`the text of the tool ${tool} reads {{ ${path} }}, which it does not accept`);
    }

    return value;
  });
}

const dataKeywords: ReadonlySet<string> = new Set(['const', 'default', 'enum', 'examples']);

const schemaMapKeywords: ReadonlySet<string> = new Set([
  '$defs',
  'definitions',
  'dependentSchemas',
  'patternProperties',
  'properties',
]);

function fillSchema(
  node: JSONObject,
  values: ReadonlyMap<string, string>,
  tool: string,
): JSONObject {
  const entries = Object.entries(node).map(([key, child]): [string, JSONValue] => {
    if (key === 'description' && typeof child === 'string') {
      return [key, fillText(child, values, tool)];
    }

    if (dataKeywords.has(key)) {
      return [key, child];
    }

    if (schemaMapKeywords.has(key) && isObject(child)) {
      return [key, fillSchemaMap(child, values, tool)];
    }

    return [key, fillValue(child, values, tool)];
  });

  return entries.every(([key, child]) => child === node[key]) ? node : Object.fromEntries(entries);
}

function isObject(node: JSONValue): node is JSONObject {
  return typeof node === 'object' && node !== null && !isList(node);
}

function isList(node: JSONValue): node is readonly JSONValue[] {
  return Array.isArray(node);
}

function fillSchemaMap(
  map: JSONObject,
  values: ReadonlyMap<string, string>,
  tool: string,
): JSONObject {
  const entries = Object.entries(map).map(([name, schema]): [string, JSONValue] => [
    name,
    isObject(schema) ? fillSchema(schema, values, tool) : schema,
  ]);

  return entries.every(([name, schema]) => schema === map[name])
    ? map
    : Object.fromEntries(entries);
}

function fillValue(node: JSONValue, values: ReadonlyMap<string, string>, tool: string): JSONValue {
  if (isList(node)) {
    const filled = node.map((item) => fillValue(item, values, tool));

    return filled.every((item, index) => item === node[index]) ? node : filled;
  }

  return isObject(node) ? fillSchema(node, values, tool) : node;
}
