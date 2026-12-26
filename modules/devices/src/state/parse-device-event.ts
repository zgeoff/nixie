import type { JsonObject } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';

const text = z.string().min(1);

const storedCodeIssued = z.object({
  codeDigest: text,
  expiresAtMs: z.int(),
  issuedBy: text.nullable(),
  actionDigest: text.nullable(),
  sessionKind: text,
  issuedOn: text.nullable(),
});

const storedEnrolled = z.object({
  codeID: text,
  deviceName: text,
  tokenDigest: text,
  actionDigest: text,
  inputDigest: text,
  sessionKind: text,
  issuedOn: text.nullable(),
});

const storedRenamed = z.object({ deviceName: text });
const storedCodeReplaced = z.object({ codeDigest: text });
const storedTokenReplaced = z.object({ tokenDigest: text });
const storedEmpty = z.object({});

const storedRevoked = z.object({
  revokedBy: text,
  actionDigest: text.nullable(),
  how: z.enum(['signed-out', 'lapsed', 'restored']),
});

const storedAllowedBy = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('host-code'), codeID: text }),
  z.object({ kind: z.literal('passkey'), passkeyID: text }),
]);

const storedPasskeyAdded = z.object({
  credentialID: text,
  publicKey: text,
  counter: z.int(),
  origin: text,
  label: text,
  isSynced: z.boolean(),
  actionDigest: text,
  allowedBy: storedAllowedBy,
});

const storedPasskeyUsed = z.object({ counter: z.int() });
const storedUnlocked = z.object({ passkeyID: text });
const storedAutoLockSet = z.object({ afterMinutes: z.int().nullable() });
const storedInputSeen = z.object({ atMs: z.int() });
const storedPasskeyEnded = z.object({ how: z.enum(['revoked', 'replaced']), by: text });

export type DeviceEvent =
  | { readonly kind: 'devices.code-issued'; readonly payload: z.output<typeof storedCodeIssued> }
  | {
      readonly kind: 'devices.code-replaced';
      readonly payload: z.output<typeof storedCodeReplaced>;
    }
  | { readonly kind: 'devices.enrolled'; readonly payload: z.output<typeof storedEnrolled> }
  | {
      readonly kind: 'devices.token-replaced';
      readonly payload: z.output<typeof storedTokenReplaced>;
    }
  | { readonly kind: 'devices.renamed'; readonly payload: z.output<typeof storedRenamed> }
  | {
      readonly kind:
        | 'devices.code-ended'
        | 'devices.locked'
        | 'devices.token-refused'
        | 'devices.used';
      readonly payload: z.output<typeof storedEmpty>;
    }
  | { readonly kind: 'devices.revoked'; readonly payload: z.output<typeof storedRevoked> }
  | {
      readonly kind: 'devices.passkey-added';
      readonly payload: z.output<typeof storedPasskeyAdded>;
    }
  | {
      readonly kind: 'devices.passkey-used';
      readonly payload: z.output<typeof storedPasskeyUsed>;
    }
  | {
      readonly kind: 'devices.passkey-ended';
      readonly payload: z.output<typeof storedPasskeyEnded>;
    }
  | { readonly kind: 'devices.unlocked'; readonly payload: z.output<typeof storedUnlocked> }
  | {
      readonly kind: 'devices.auto-lock-set';
      readonly payload: z.output<typeof storedAutoLockSet>;
    }
  | { readonly kind: 'devices.input-seen'; readonly payload: z.output<typeof storedInputSeen> };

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
    .with('devices.enrolled', (named) => ({
      kind: named,
      payload: parseStored(named, storedEnrolled, payload),
    }))
    .with('devices.renamed', (named) => ({
      kind: named,
      payload: parseStored(named, storedRenamed, payload),
    }))
    .with('devices.token-replaced', (named) => ({
      kind: named,
      payload: parseStored(named, storedTokenReplaced, payload),
    }))
    .with(
      'devices.code-ended',
      'devices.locked',
      'devices.token-refused',
      'devices.used',
      (named) => ({ kind: named, payload: parseStored(named, storedEmpty, payload) }),
    )
    .with('devices.unlocked', (named) => ({
      kind: named,
      payload: parseStored(named, storedUnlocked, payload),
    }))
    .with('devices.auto-lock-set', (named) => ({
      kind: named,
      payload: parseStored(named, storedAutoLockSet, payload),
    }))
    .with('devices.input-seen', (named) => ({
      kind: named,
      payload: parseStored(named, storedInputSeen, payload),
    }))
    .with('devices.revoked', (named) => ({
      kind: named,
      payload: parseStored(named, storedRevoked, payload),
    }))
    .with('devices.passkey-added', (named) => ({
      kind: named,
      payload: parseStored(named, storedPasskeyAdded, payload),
    }))
    .with('devices.passkey-used', (named) => ({
      kind: named,
      payload: parseStored(named, storedPasskeyUsed, payload),
    }))
    .with('devices.passkey-ended', (named) => ({
      kind: named,
      payload: parseStored(named, storedPasskeyEnded, payload),
    }))
    .otherwise(() => {
      throw new Error(`${kind} is not a devices event kind`);
    });
}
