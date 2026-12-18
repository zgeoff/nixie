import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';

const text = z.string().min(1);

const codeIssued = z.object({
  codeDigest: text,
  expiresAtMs: z.int(),
  sessionKind: text,
  issuedBy: text.nullable(),
  actionDigest: text.nullable(),
});

const enrolled = z.object({
  codeID: text,
  sessionKind: text,
  deviceName: text,
  tokenDigest: text,
  actionDigest: text,
  inputDigest: text,
});

const revoked = z.object({ revokedBy: text, actionDigest: text.nullable() });

const eventSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('devices.code-issued'), payload: codeIssued }),
  z.object({ kind: z.literal('devices.code-replaced'), payload: z.object({ codeDigest: text }) }),
  z.object({ kind: z.literal('devices.enrolled'), payload: enrolled }),
  z.object({ kind: z.literal('devices.token-replaced'), payload: z.object({ tokenDigest: text }) }),
  z.object({ kind: z.literal('devices.used'), payload: z.object({}) }),
  z.object({ kind: z.literal('devices.revoked'), payload: revoked }),
]);

// Checks one event's kind and payload against the event shapes; the projection applies only what
// passes.
export function parseDeviceEvent(kind: string, payload: JsonObject) {
  return eventSchema.safeParse({ kind, payload });
}
