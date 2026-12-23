import { parseStored } from '@heynixie/kernel';
import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { TEXT_TYPE, THREAD_KINDS } from '../constants.ts';
import { text } from './own-types.ts';

// A copy would lose a key such as __proto__, which the type that declared the value may take.
const jsonValue = z.custom<JsonValue>((value) => value !== undefined);
const storedText = z.object({ value: text.value });
const storedSaid = storedText.extend({ isCutShort: z.boolean().optional() });

const storedDelivered = z.object({
  // Older deliveries name their type in the clear alone.
  type: z.string().optional(),
  value: jsonValue,
  hasWords: z.boolean().optional(),
  dueAtMs: z.number().optional(),
  isPastLimit: z.boolean().optional(),
});

interface MessageEvent {
  readonly kind: (typeof THREAD_KINDS)['delivered' | 'said' | 'heard'];

  // The type that the event names in the clear.
  readonly type: string;
}

export interface MessagePayload {
  readonly type: string;
  readonly value: unknown;

  // The type held words when the message came, as text's does.
  readonly hasWords: boolean;
  readonly dueAtMs: number | null;
  readonly isPastLimit: boolean;

  // Whoever heard it may not have heard it all.
  readonly isCutShort: boolean;
}

// The one reader of what a message says. It takes every shape a kept store holds and gives today's,
// and throws UnreadableEventError for one that doesn't fit. Words are checked here, and any other
// value belongs to the feature that declared its type.
export function parseMessagePayload(event: MessageEvent, payload: unknown): MessagePayload {
  if (event.kind !== THREAD_KINDS.delivered) {
    const words = parseStored(event.kind, storedSaid, payload);

    return {
      type: TEXT_TYPE,
      value: words.value,
      hasWords: false,
      dueAtMs: null,
      isPastLimit: false,
      isCutShort: words.isCutShort === true,
    };
  }

  const stored = parseStored(event.kind, storedDelivered, payload);
  const type = stored.type ?? event.type;

  return {
    type,
    value: type === TEXT_TYPE ? parseStored(event.kind, storedText, payload).value : stored.value,
    hasWords: stored.hasWords === true,
    dueAtMs: stored.dueAtMs ?? null,
    isPastLimit: stored.isPastLimit === true,
    isCutShort: false,
  };
}
