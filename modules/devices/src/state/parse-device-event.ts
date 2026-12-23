import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { parseEnrolled } from './parse-enrolled.ts';
import type { Enrolled } from './parse-enrolled.ts';

const text = z.string().min(1);

const storedCodeIssued = z.object({
  codeDigest: text,
  expiresAtMs: z.int(),
  issuedBy: text.nullable(),
  actionDigest: text.nullable(),
});

const storedCodeReplaced = z.object({ codeDigest: text });
const storedTokenReplaced = z.object({ tokenDigest: text });
const storedUsed = z.object({});
const storedRevoked = z.object({ revokedBy: text, actionDigest: text.nullable() });

export type DeviceEvent =
  | { readonly kind: 'devices.code-issued'; readonly payload: z.output<typeof storedCodeIssued> }
  | {
      readonly kind: 'devices.code-replaced';
      readonly payload: z.output<typeof storedCodeReplaced>;
    }
  | { readonly kind: 'devices.enrolled'; readonly payload: Enrolled }
  | {
      readonly kind: 'devices.token-replaced';
      readonly payload: z.output<typeof storedTokenReplaced>;
    }
  | { readonly kind: 'devices.used'; readonly payload: z.output<typeof storedUsed> }
  | { readonly kind: 'devices.revoked'; readonly payload: z.output<typeof storedRevoked> };

// The one reader of each devices event. It takes every shape a kept store holds and gives today's,
// and throws UnreadableEventError for one that doesn't fit.
export function parseDeviceEvent(kind: string, payload: JsonObject): DeviceEvent {
  return match(kind)
    .returnType<DeviceEvent>()
    .with('devices.code-issued', (named) => ({
      kind: named,
      payload: parseStored(named, storedCodeIssued, payload),
    }))
    .with('devices.code-replaced', (named) => ({
      kind: named,
      payload: parseStored(named, storedCodeReplaced, payload),
    }))
    .with('devices.enrolled', (named) => ({ kind: named, payload: parseEnrolled(payload) }))
    .with('devices.token-replaced', (named) => ({
      kind: named,
      payload: parseStored(named, storedTokenReplaced, payload),
    }))
    .with('devices.used', (named) => ({
      kind: named,
      payload: parseStored(named, storedUsed, payload),
    }))
    .with('devices.revoked', (named) => ({
      kind: named,
      payload: parseStored(named, storedRevoked, payload),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not a devices event kind`);
    });
}
