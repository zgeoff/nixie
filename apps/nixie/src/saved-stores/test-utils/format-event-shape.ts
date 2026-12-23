import type { Reference } from '@heynixie/events';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { JSON_VALUE } from './constants.ts';
import { formatShape } from './format-shape.ts';

export interface StoredEvent {
  readonly kind: string;
  readonly clear: JsonObject;
  readonly payload: JsonObject;
  readonly references: readonly Reference[];
  readonly attachments: readonly Uint8Array[];
}

// The event's line of shapes.txt.
export function formatEventShape(event: StoredEvent, dataKeys: readonly string[]): string {
  const clear = formatShape(event.clear, 'clear', dataKeys);
  const payload = formatShape(event.payload, 'payload', dataKeys);

  const references = joinDistinct(
    event.references.map((reference) => `${reference.role}:${reference.target.type}`),
  );

  const attachments = joinDistinct(
    event.attachments.map((bytes) => {
      const held = parseJSON(bytes);

      return held === undefined ? 'bytes' : formatShape(held, 'attachments', dataKeys);
    }),
  );

  return `${event.kind} clear${clear} payload${payload} references[${references}] attachments[${attachments}]`;
}

function joinDistinct(parts: readonly string[]): string {
  return [...new Set(parts)].toSorted().join('|');
}

// Undefined for bytes that hold no JSON.
function parseJSON(bytes: Uint8Array): JsonValue | undefined {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);

    return JSON_VALUE.parse(JSON.parse(text));
  } catch {
    return undefined;
  }
}
