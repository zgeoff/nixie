import { expect, test } from 'bun:test';
import type { Assertion } from './challenge-for';
import { createPasskeyState } from './passkey-state';
import { readPendingBinding } from './read-pending-binding';

function setupTest() {
  const passkeys = createPasskeyState();

  const assertion: Assertion = {
    id: 'credential-plum',
    rawId: 'credential-plum',
    response: {
      clientDataJSON: Buffer.from('not client data').toString('base64url'),
      authenticatorData: 'AAAA',
      signature: 'AAAA',
    },
    clientExtensionResults: {},
    type: 'public-key',
  };

  return {
    passkeys,
    malformed: assertion,
    assertionFor: (challenge: string): Assertion => ({
      ...assertion,
      response: {
        ...assertion.response,
        clientDataJSON: Buffer.from(
          JSON.stringify({ type: 'webauthn.get', challenge, origin: 'https://nixie.example.org' }),
        ).toString('base64url'),
      },
    }),
  };
}

test('it returns the check that the session asked the challenge for', () => {
  const ctx = setupTest();

  ctx.passkeys.challenges.set('challenge-plum', {
    identityID: 'identity-laptop',
    binding: { kind: 'locked_answer', op: 'set_up', lockKey: 'digest-plum' },
    issuedAt: 1000,
  });

  const binding = readPendingBinding(
    { passkeys: ctx.passkeys },
    { identityID: 'identity-laptop' },
    ctx.assertionFor('challenge-plum'),
  );

  expect(binding).toStrictEqual({ kind: 'locked_answer', op: 'set_up', lockKey: 'digest-plum' });
});

test('it leaves the challenge for the passkey check to take', () => {
  const ctx = setupTest();

  ctx.passkeys.challenges.set('challenge-plum', {
    identityID: 'identity-laptop',
    binding: { kind: 'register' },
    issuedAt: 1000,
  });

  readPendingBinding(
    { passkeys: ctx.passkeys },
    { identityID: 'identity-laptop' },
    ctx.assertionFor('challenge-plum'),
  );

  expect(ctx.passkeys.challenges.has('challenge-plum')).toBeTrue();
});

test('it returns null for a challenge that another session asked for', () => {
  const ctx = setupTest();

  ctx.passkeys.challenges.set('challenge-plum', {
    identityID: 'identity-phone',
    binding: { kind: 'locked_answer', op: 'set_up', lockKey: 'digest-plum' },
    issuedAt: 1000,
  });

  const binding = readPendingBinding(
    { passkeys: ctx.passkeys },
    { identityID: 'identity-laptop' },
    ctx.assertionFor('challenge-plum'),
  );

  expect(binding).toBeNull();
});

test('it returns null for a challenge that the server never issued', () => {
  const ctx = setupTest();

  const binding = readPendingBinding(
    { passkeys: ctx.passkeys },
    { identityID: 'identity-laptop' },
    ctx.assertionFor('challenge-unknown'),
  );

  expect(binding).toBeNull();
});

test('it returns null for client data that is not JSON', () => {
  const ctx = setupTest();

  const binding = readPendingBinding(
    { passkeys: ctx.passkeys },
    { identityID: 'identity-laptop' },
    ctx.malformed,
  );

  expect(binding).toBeNull();
});
