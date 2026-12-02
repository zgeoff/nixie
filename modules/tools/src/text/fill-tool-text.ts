import type { JSONObject, JSONValue } from '@heynixie/log/records';
import { templatePathPattern } from '@heynixie/wire/text';
import type { ToolDefinition } from '../types';

// Fills the `{{ path }}` variables of a tool's description and of each field description in its
// input schema, at any depth. The output schema stays as written, because the model never reads it.
// A definition with no variable comes back as the same object.
export function fillToolText(
  definition: ToolDefinition,
  values: ReadonlyMap<string, string>,
): ToolDefinition {
  const description = fillText(definition.description, values, definition.name);
  const input = fillObject(definition.input, values, definition.name);

  return description === definition.description && input === definition.input
    ? definition
    : { ...definition, description, input };
}

function fillText(text: string, values: ReadonlyMap<string, string>, tool: string): string {
  return text.replaceAll(templatePathPattern, (_match, inner: string) => {
    const path = inner.trim();
    const value = values.get(path);

    if (value === undefined) {
      throw new Error(`the text of the tool ${tool} reads {{ ${path} }}, which it does not accept`);
    }

    return value;
  });
}

function fillObject(
  node: JSONObject,
  values: ReadonlyMap<string, string>,
  tool: string,
): JSONObject {
  const entries = Object.entries(node).map(([key, child]): [string, JSONValue] => [
    key,
    key === 'description' && typeof child === 'string'
      ? fillText(child, values, tool)
      : fillValue(child, values, tool),
  ]);

  return entries.every(([key, child]) => child === node[key]) ? node : Object.fromEntries(entries);
}

function fillValue(node: JSONValue, values: ReadonlyMap<string, string>, tool: string): JSONValue {
  if (isList(node)) {
    const filled = node.map((item) => fillValue(item, values, tool));

    return filled.every((item, index) => item === node[index]) ? node : filled;
  }

  return typeof node === 'object' && node !== null ? fillObject(node, values, tool) : node;
}

function isList(node: JSONValue): node is readonly JSONValue[] {
  return Array.isArray(node);
}
