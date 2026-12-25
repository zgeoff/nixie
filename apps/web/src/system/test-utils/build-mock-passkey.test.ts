import { expect, test } from 'bun:test';
import { buildMockPasskey } from './build-mock-passkey.ts';

test('it builds a live passkey, with the fields given in place of its own', () => {
  expect(buildMockPasskey({ label: 'Desk key', isSynced: true })).toStrictEqual({
    passkeyID: 'passkey-1',
    label: 'Desk key',
    isSynced: true,
    allowedBy: 'host-code',
    addedAtMs: 1_800_000_000_000,
    lastUsedAtMs: null,
    endedAtMs: null,
    neededFor: [],
  });
});
