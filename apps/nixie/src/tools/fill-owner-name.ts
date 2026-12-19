import type { ToolSpec } from '@heynixie/agent';
import type { JsonObject, JsonValue } from '@heynixie/kernel';

// Tool text names the person nixie works for as {{ owner.name }}, or {{ owner.nameAtSentenceStart }}
// at the start of a sentence, so a feature takes no owner name for its text. The model reads the
// configured name in their place, in each description and in each field's text.
export function fillOwnerName(specs: readonly ToolSpec[], ownerName: string): readonly ToolSpec[] {
  return specs.map((spec) => ({
    name: spec.name,
    description: fillText(spec.description, ownerName),
    inputSchema: fillObject(spec.inputSchema, ownerName),
  }));
}

function fillText(text: string, ownerName: string): string {
  const atSentenceStart = `${ownerName.charAt(0).toUpperCase()}${ownerName.slice(1)}`;

  return text
    .replaceAll('{{ owner.name }}', ownerName)
    .replaceAll('{{ owner.nameAtSentenceStart }}', atSentenceStart);
}

function fillObject(node: JsonObject, ownerName: string): JsonObject {
  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, fillValue(value, ownerName)]),
  );
}

function fillValue(value: JsonValue, ownerName: string): JsonValue {
  if (typeof value === 'string') {
    return fillText(value, ownerName);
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
