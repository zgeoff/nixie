import { expect, test } from 'bun:test';
import { formatServerAccess } from './format-server-access.ts';
import { buildMockServer } from './test-utils/build-mock-server.ts';

test.each([
  ['a server with a key', { access: 'key', signIn: null }, 'Connected with a key'],
  [
    'a server that you signed in to',
    { access: 'signed-in', signIn: { clientID: 'pear', scopes: [], isEnded: false } },
    'Signed in',
  ],
  [
    'a server that you never signed in to',
    { access: 'needs-sign-in', signIn: { clientID: 'pear', scopes: [], isEnded: false } },
    'Needs you to sign in',
  ],
  [
    'a server whose sign-in ended',
    { access: 'needs-sign-in', signIn: { clientID: 'pear', scopes: [], isEnded: true } },
    'The sign-in ended',
  ],
] as const)('it says how %s stands', (_name, changes, expected) => {
  expect(formatServerAccess(buildMockServer(changes))).toBe(expected);
});
