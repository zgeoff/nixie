import { expect, test } from 'bun:test';
import type { LockChallenge } from '../types';
import { bindLockChallenge } from './bind-lock-challenge';

function setupTest() {
  const challenge: LockChallenge = {
    prfSalt: 'salt-of-the-vault',
    publicKey: 'public-key-plum',
    copies: [{ credentialID: 'credential-plum', wrapped: 'wrapped-for-plum' }],
    recoveryCopy: 'wrapped-under-the-code',
    lockKey: 'digest-plum',
    recoveryKeyID: 'key-fig',
  };

  return { challenge };
}

test('it binds a setup to the public key digest and returns the recovery copy', () => {
  const ctx = setupTest();
  const bound = bindLockChallenge({ kind: 'locked_answer', op: 'set_up' }, ctx.challenge);

  expect(bound).toStrictEqual({
    binding: { kind: 'locked_answer', op: 'set_up', lockKey: 'digest-plum' },
    prfSalt: 'salt-of-the-vault',
    lock: {
      publicKey: 'public-key-plum',
      copies: [{ credentialID: 'credential-plum', wrapped: 'wrapped-for-plum' }],
      recoveryCopy: 'wrapped-under-the-code',
    },
  });
});

test('it binds a new recovery code to the recovery copy too and returns no recovery copy', () => {
  const ctx = setupTest();
  const bound = bindLockChallenge({ kind: 'locked_answer', op: 'recovery_code' }, ctx.challenge);

  expect(bound).toStrictEqual({
    binding: {
      kind: 'locked_answer',
      op: 'recovery_code',
      lockKey: 'digest-plum',
      recoveryKeyID: 'key-fig',
    },
    prfSalt: 'salt-of-the-vault',
    lock: {
      publicKey: 'public-key-plum',
      copies: [{ credentialID: 'credential-plum', wrapped: 'wrapped-for-plum' }],
    },
  });
});

test('it binds a setup in a vault with no lock key pair to null', () => {
  const ctx = setupTest();

  const bound = bindLockChallenge(
    { kind: 'locked_answer', op: 'set_up' },
    {
      ...ctx.challenge,
      publicKey: null,
      copies: [],
      recoveryCopy: null,
      lockKey: null,
      recoveryKeyID: null,
    },
  );

  expect(bound.binding).toStrictEqual({ kind: 'locked_answer', op: 'set_up', lockKey: null });
});
