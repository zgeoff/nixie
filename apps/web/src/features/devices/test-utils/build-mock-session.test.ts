import { expect, test } from 'bun:test';
import { buildMockSession } from './build-mock-session.ts';

test('it builds an open browser from a host code, with the fields given in place of its own', () => {
  const session = buildMockSession({ sessionID: 'session-9', deviceName: 'Shed laptop' });

  expect(session).toStrictEqual({
    sessionID: 'session-9',
    sessionKind: 'app',
    deviceName: 'Shed laptop',
    createdAtMs: 1_800_000_000_000,
    lastUsedAtMs: 1_800_000_000_000,
    isThisOne: false,
    issuedOn: null,
    lock: 'open',
  });
});
