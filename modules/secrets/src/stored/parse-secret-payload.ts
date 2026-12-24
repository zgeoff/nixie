import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import type { OpenedSecret } from './types.ts';

// A text that is missing or doesn't fit reads as none, so one that is lost takes no other with it.
const textOrNone = z
  .unknown()
  .optional()
  .transform((text) => (typeof text === 'string' ? text : null));

const lockedValueSchema = z.object({ sealed: z.string(), boundTo: z.string() });

const lockedOrNone = z
  .unknown()
  .optional()
  .transform((locked) => lockedValueSchema.safeParse(locked).data ?? null);

const secretPayloadSchema = z.object({
  value: textOrNone,
  label: textOrNone,
  shortID: textOrNone,
  locked: lockedOrNone,
  signingKey: textOrNone,
});

// What a stored version seals. Whoever sends the value refuses one that reads as none.
export function parseSecretPayload(eventKind: string, payload: JsonObject): OpenedSecret {
  return parseStored(eventKind, secretPayloadSchema, payload);
}
