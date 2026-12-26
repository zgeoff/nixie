import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseDeviceEvent } from './parse-device-event.ts';
import type { DeviceEvent } from './parse-device-event.ts';

test.each<DeviceEvent>([
  {
    kind: 'devices.code-issued',
    payload: {
      codeDigest: 'c-1',
      expiresAtMs: 9,
      issuedBy: null,
      actionDigest: null,
      sessionKind: 'app',
      issuedOn: null,
    },
  },
  {
    kind: 'devices.code-issued',
    payload: {
      codeDigest: 'c-1',
      expiresAtMs: 9,
      issuedBy: 'a-1',
      actionDigest: 'd-1',
      sessionKind: 'app',
      issuedOn: 's-1',
    },
  },
  { kind: 'devices.code-replaced', payload: { codeDigest: 'c-2' } },
  { kind: 'devices.code-ended', payload: {} },
  {
    kind: 'devices.enrolled',
    payload: {
      codeID: 'o-1',
      deviceName: 'Desk',
      tokenDigest: 't-1',
      actionDigest: 'd-1',
      inputDigest: 'i-1',
      sessionKind: 'app',
      issuedOn: null,
    },
  },
  {
    kind: 'devices.enrolled',
    payload: {
      codeID: 'o-1',
      deviceName: 'Desk',
      tokenDigest: 't-1',
      actionDigest: 'd-1',
      inputDigest: 'i-1',
      sessionKind: 'screen',
      issuedOn: 's-1',
    },
  },
  { kind: 'devices.token-replaced', payload: { tokenDigest: 't-2' } },
  { kind: 'devices.renamed', payload: { deviceName: 'Porch' } },
  { kind: 'devices.token-refused', payload: {} },
  { kind: 'devices.used', payload: {} },
  {
    kind: 'devices.revoked',
    payload: { revokedBy: 'a-1', actionDigest: 'd-1', how: 'signed-out' },
  },
  { kind: 'devices.revoked', payload: { revokedBy: 'a-1', actionDigest: null, how: 'lapsed' } },
  {
    kind: 'devices.passkey-added',
    payload: {
      credentialID: 'cr-1',
      publicKey: 'key',
      counter: 0,
      origin: 'https://nixie.example',
      label: 'Desk',
      isSynced: true,
      actionDigest: 'd-1',
      allowedBy: { kind: 'host-code', codeID: 'o-1' },
    },
  },
  { kind: 'devices.passkey-used', payload: { counter: 3 } },
  { kind: 'devices.passkey-ended', payload: { how: 'replaced', by: 'p-2' } },
  { kind: 'devices.locked', payload: {} },
  { kind: 'devices.unlocked', payload: { passkeyID: 'p-1' } },
  { kind: 'devices.auto-lock-set', payload: { afterMinutes: 10 } },
  { kind: 'devices.auto-lock-set', payload: { afterMinutes: null } },
  { kind: 'devices.input-seen', payload: { atMs: 9 } },
])('it reads $kind with $payload, and drops a field it does not know', (event) => {
  const parsed = parseDeviceEvent(event.kind, { ...event.payload, stale: true });

  expect(parsed).toStrictEqual(event);
});

test.each([
  ['devices.code-issued', { codeDigest: 'c-1', expiresAtMs: 9, issuedBy: null }, 'actionDigest'],
  ['devices.code-replaced', { codeDigest: '' }, 'codeDigest'],
  [
    'devices.enrolled',
    { codeID: 'o-1', tokenDigest: 't-1', actionDigest: 'd-1', inputDigest: 'i-1' },
    'deviceName',
  ],
  ['devices.token-replaced', {}, 'tokenDigest'],
  ['devices.revoked', { actionDigest: null, how: 'lapsed' }, 'revokedBy'],
  ['devices.revoked', { revokedBy: 'a-1', actionDigest: null }, 'how'],
  ['devices.passkey-used', {}, 'counter'],
  ['devices.passkey-ended', { how: 'lost', by: 'p-2' }, 'how'],
  ['devices.unlocked', {}, 'passkeyID'],
  ['devices.auto-lock-set', { afterMinutes: 1.5 }, 'afterMinutes'],
  ['devices.input-seen', {}, 'atMs'],
])('it refuses %s with %o, and names the field', (kind, payload, field) => {
  expect(() => parseDeviceEvent(kind, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});

test('it refuses a kind that is no devices event', () => {
  expect(() => parseDeviceEvent('devices.lost', {})).toThrow(
    'devices.lost is not a devices event kind',
  );
});
