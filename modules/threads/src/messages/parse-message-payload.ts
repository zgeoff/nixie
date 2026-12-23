import { parseStored } from '@heynixie/kernel';
import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { TEXT_TYPE, THREAD_KINDS } from '../constants.ts';
import { text } from './own-types.ts';

// A copy would lose a key such as __proto__, which the type that declared the value may take.
const jsonValue = z.custom<JsonValue>((value) => value !== undefined);
const storedText = z.object({ value: text.value });

const storedDelivered = z.object({
  type: z.string(),
  value: jsonValue,
  hasWords: z.boolean().optional(),
  dueAtMs: z.number().optional(),
  isPastLimit: z.boolean().optional(),
});

type MessageKind = typeof THREAD_KINDS.delivered | typeof THREAD_KINDS.said;

export interface MessagePayload {
  readonly type: string;
  readonly value: unknown;

  // The type held words when the message came, as text's does.
  readonly hasWords: boolean;
  readonly dueAtMs: number | null;
  readonly isPastLimit: boolean;
}

// The one reader of what a message says. It throws UnreadableEventError for one that doesn't fit.
// Words are checked here, and any other value belongs to the feature that declared its type.
export function parseMessagePayload(kind: MessageKind, payload: unknown): MessagePayload {
  if (kind === THREAD_KINDS.said) {
    return {
      type: TEXT_TYPE,
      value: parseStored(kind, storedText, payload).value,
      hasWords: false,
      dueAtMs: null,
      isPastLimit: false,
    };
  }

  const stored = parseStored(kind, storedDelivered, payload);
  const type = stored.type;

  return {
    type,
    value: type === TEXT_TYPE ? parseStored(kind, storedText, payload).value : stored.value,
    hasWords: stored.hasWords === true,
    dueAtMs: stored.dueAtMs ?? null,
    isPastLimit: stored.isPastLimit === true,
  };
}
