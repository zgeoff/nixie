import { parseStored } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import type { SecretPayload } from './types.ts';

// A label or a short ID that is missing or doesn't fit reads as none, so the value can still be sent.
const textOrNone = z
  .unknown()
  .optional()
  .transform((text) => (typeof text === 'string' ? text : null));

const secretPayloadSchema = z.object({
  value: z.string(),
  label: textOrNone,
  shortID: textOrNone,
});

// What a stored version seals. Its error names the field and never the value.
export function parseSecretPayload(eventKind: string, payload: JsonObject): SecretPayload {
  return parseStored(eventKind, secretPayloadSchema, payload);
}
