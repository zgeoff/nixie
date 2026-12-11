import { expect, test } from 'bun:test';
import { buildCanonicalBinding } from './build-canonical-binding';

test('#buildCanonicalBinding differs when the ticked places of an answer differ', () => {
  const base = {
    kind: 'answer' as const,
    proposalID: 'proposal-1',
    actionHash: 'sha256:abc',
    choice: 'approve' as const,
  };

  expect(buildCanonicalBinding({ ...base, tickedPlaces: [0] })).not.toBe(
    buildCanonicalBinding({ ...base, tickedPlaces: [0, 1] }),
  );
});

test.each([
  [
    { kind: 'admin' as const, action: 'turn_connection_on' as const, target: 'k3x9m2p7qa' },
    { kind: 'admin' as const, action: 'finish_connection_sign_in' as const, target: 'k3x9m2p7qa' },
  ],
  [
    { kind: 'admin' as const, action: 'set_model_key' as const, target: 'work-key' },
    { kind: 'admin' as const, action: 'set_model_key' as const, target: 'other-key' },
  ],
])('#buildCanonicalBinding differs between two admin bindings', (first, second) => {
  expect(buildCanonicalBinding(first)).not.toBe(buildCanonicalBinding(second));
});

test.each([
  [
    { kind: 'vault_write' as const, op: 'update' as const, digest: 'digest-a' },
    { kind: 'vault_write' as const, op: 'update' as const, digest: 'digest-b' },
  ],
  [
    { kind: 'vault_write' as const, op: 'update' as const, digest: 'digest-a' },
    { kind: 'vault_write' as const, op: 'forget' as const, digest: 'digest-a' },
  ],
  [
    { kind: 'locked_answer' as const, account: 'acct-1', op: 'reveal' as const },
    { kind: 'locked_answer' as const, account: 'acct-2', op: 'reveal' as const },
  ],
  [
    { kind: 'locked_answer' as const, op: 'set_up' as const, lockKey: 'digest-plum' },
    { kind: 'locked_answer' as const, op: 'set_up' as const, lockKey: 'digest-pear' },
  ],
  [
    { kind: 'locked_answer' as const, op: 'set_up' as const, lockKey: null },
    { kind: 'locked_answer' as const, op: 'set_up' as const },
  ],
  [
    { kind: 'locked_answer' as const, op: 'set_up' as const, lockKey: 'digest-plum' },
    { kind: 'locked_answer' as const, op: 'recovery_code' as const, lockKey: 'digest-plum' },
  ],
  [
    {
      kind: 'locked_answer' as const,
      op: 'recovery_code' as const,
      lockKey: 'digest-plum',
      recoveryKeyID: 'key-fig',
    },
    {
      kind: 'locked_answer' as const,
      op: 'recovery_code' as const,
      lockKey: 'digest-plum',
      recoveryKeyID: 'key-lime',
    },
  ],
])('#buildCanonicalBinding differs between two vault bindings', (first, second) => {
  expect(buildCanonicalBinding(first)).not.toBe(buildCanonicalBinding(second));
});

test('#buildCanonicalBinding gives a check on an entry the text it had before the lock key pair', () => {
  const text = buildCanonicalBinding({ kind: 'locked_answer', account: 'acct-1', op: 'reveal' });

  expect(text).toBe('{"kind":"locked_answer","account":"acct-1","op":"reveal","digest":null}');
});

test('#buildCanonicalBinding differs between register checks bound to different lock key pairs', () => {
  expect(buildCanonicalBinding({ kind: 'register', lockKey: 'digest-of-key-1' })).not.toBe(
    buildCanonicalBinding({ kind: 'register', lockKey: 'digest-of-key-2' }),
  );
});

test('#buildCanonicalBinding gives a register check with no lock key pair its kind alone', () => {
  expect(buildCanonicalBinding({ kind: 'register' })).toBe('{"kind":"register"}');
});
