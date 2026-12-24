import type { JsonObject, JsonValue } from '@heynixie/kernel';
import type { ToolSpec } from '../../types.ts';
import { fillOwnerText } from '../../words/render/fill-owner-text.ts';

// Tool text names the person nixie works for as {{ owner.name }}, or {{ owner.nameAtSentenceStart }}
// at the start of a sentence, so a feature takes no owner name for its text. The model reads the
// configured name in their place, in each description and in each field's text.
export function fillOwnerName(specs: readonly ToolSpec[], ownerName: string): readonly ToolSpec[] {
  return specs.map((spec) => ({
    name: spec.name,
    description: fillOwnerText(spec.description, ownerName),
    inputSchema: fillObject(spec.inputSchema, ownerName),
  }));
}

function fillObject(node: JsonObject, ownerName: string): JsonObject {
  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, fillValue(value, ownerName)]),
  );
}

function fillValue(value: JsonValue, ownerName: string): JsonValue {
  if (typeof value === 'string') {
    return fillOwnerText(value, ownerName);
  }

  if (isList(value)) {
    return value.map((item) => fillValue(item, ownerName));
  }

  if (value !== null && typeof value === 'object') {
    return fillObject(value, ownerName);
  }

  return value;
}

function isList(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}
