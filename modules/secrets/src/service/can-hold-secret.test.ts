import { expect, test } from 'bun:test';
import { canHoldSecret } from './can-hold-secret.ts';

test.each([
  ['a stored value', 'secrets.secret-stored', { secret: { ref: 'post/token/1' } }],
  ["a secret's own sites and sign-in", 'secrets.sites-changed', { ref: 'post/token/1' }],
  ['a sign-in that waits for its return', 'secrets.sign-in-asked', { sessionID: 'session-1' }],
  ['a kind of the service that nobody declared', 'secrets.passkey-stored', {}],
  ["a secret's version under another owner", 'mail.token-stored', { secret: { version: 1 } }],
  ['a clear part that names a secret in a shape nobody knows', 'mail.token-kept', { secret: null }],
])('it says that %s can hold a secret', (_case, kind, clear) => {
  expect(canHoldSecret({ kind, clear })).toBe(true);
});

test.each([
  ['a renewal mark', 'secrets.secret-renewal', { renewal: { ref: 'post/token/1' } }],
  ['a removal', 'secrets.removed', { ref: 'post/token/1', outcome: 'confirmed' }],
  ['the action that signed in', 'secrets.signed-in', { ref: 'post/token/1', actionID: 'act-7' }],
  ['the end of a sign-in', 'secrets.sign-in-ended', { outcome: 'expired' }],
  ["another feature's event", 'garden.planted', { row: 2 }],
])('it says that %s holds no secret', (_case, kind, clear) => {
  expect(canHoldSecret({ kind, clear })).toBe(false);
});
