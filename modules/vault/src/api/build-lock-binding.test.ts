import { expect, test } from 'bun:test';
import { buildLockBinding } from './build-lock-binding';

test('it binds a setup to the lock key that its own challenge returned', () => {
  const built = buildLockBinding(
    { kind: 'locked_answer', op: 'set_up', lockKey: 'digest-plum' },
    'set_up',
  );

  expect(built).toStrictEqual({
    binding: { kind: 'locked_answer', op: 'set_up', lockKey: 'digest-plum' },
    bound: { lockKey: 'digest-plum', recoveryKeyID: null },
  });
});

test('it binds a setup to no lock key when its challenge returned none', () => {
  const built = buildLockBinding({ kind: 'locked_answer', op: 'set_up', lockKey: null }, 'set_up');

  expect(built).toStrictEqual({
    binding: { kind: 'locked_answer', op: 'set_up', lockKey: null },
    bound: { lockKey: null, recoveryKeyID: null },
  });
});

test('it binds a new recovery code to the lock key and the recovery copy of its challenge', () => {
  const built = buildLockBinding(
    {
      kind: 'locked_answer',
      op: 'recovery_code',
      lockKey: 'digest-plum',
      recoveryKeyID: 'key-fig',
    },
    'recovery_code',
  );

  expect(built).toStrictEqual({
    binding: {
      kind: 'locked_answer',
      op: 'recovery_code',
      lockKey: 'digest-plum',
      recoveryKeyID: 'key-fig',
    },
    bound: { lockKey: 'digest-plum', recoveryKeyID: 'key-fig' },
  });
});

test.each([
  { title: 'no pending challenge', pending: null },
  {
    title: 'a challenge for a reveal',
    pending: { kind: 'locked_answer', op: 'reveal', account: 'forum' },
  },
  {
    title: 'a challenge for a new recovery code',
    pending: {
      kind: 'locked_answer',
      op: 'recovery_code',
      lockKey: 'digest-plum',
      recoveryKeyID: 'key-fig',
    },
  },
  { title: 'a challenge to revoke a passkey', pending: { kind: 'revoke', passkeyID: 'passkey-1' } },
] as const)('it takes no bound value for a setup from $title', (row) => {
  const built = buildLockBinding(row.pending, 'set_up');

  expect(built).toStrictEqual({ binding: { kind: 'locked_answer', op: 'set_up' }, bound: null });
});
