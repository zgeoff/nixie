import type { CODING_CLEARS } from '@heynixie/coding';
import type { JsonObject } from '@heynixie/events';
import type { z } from 'zod';
import type { PlannedEvent } from '../types.ts';

type CodingKind = keyof typeof CODING_CLEARS;

interface EventParts<Kind extends CodingKind> {
  readonly kind: Kind;
  readonly atMs: number;

  // the assistant for what it asked for, and nixie itself for what a session did
  readonly by: 'assistant' | 'system';
  readonly clear: z.input<(typeof CODING_CLEARS)[Kind]>;
  readonly payload?: JsonObject;
}

export function buildPlannedEvent<Kind extends CodingKind>(parts: EventParts<Kind>): PlannedEvent {
  return {
    type: 'event',
    kind: parts.kind,
    atMs: parts.atMs,
    by: parts.by,
    clear: { ...parts.clear },
    payload: parts.payload ?? {},
  };
}
