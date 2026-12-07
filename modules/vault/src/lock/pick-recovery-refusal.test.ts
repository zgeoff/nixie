import { expect, test } from 'bun:test';
import { pickRecoveryRefusal } from './pick-recovery-refusal';

test.each([
  {
    title: 'allows a passkey with a copy to replace the recovery copy that its challenge returned',
    state: {
      currentLockKey: 'digest-plum',
      currentRecoveryKeyID: 'key-fig',
      boundLockKey: 'digest-plum',
      boundRecoveryKeyID: 'key-fig',
      holdsCopy: true,
    },
    refusal: null,
  },
  {
    title: 'refuses while the vault has no lock key pair',
    state: {
      currentLockKey: null,
      currentRecoveryKeyID: null,
      boundLockKey: null,
      boundRecoveryKeyID: null,
      holdsCopy: false,
    },
    refusal: 'no_lock_key',
  },
  {
    title: 'refuses a recovery copy that another replacement already replaced',
    state: {
      currentLockKey: 'digest-plum',
      currentRecoveryKeyID: 'key-lime',
      boundLockKey: 'digest-plum',
      boundRecoveryKeyID: 'key-fig',
      holdsCopy: true,
    },
    refusal: 'lock_key_exists',
  },
  {
    title: 'refuses a recovery copy made for a lock key pair that another one replaced',
    state: {
      currentLockKey: 'digest-pear',
      currentRecoveryKeyID: 'key-lime',
      boundLockKey: 'digest-plum',
      boundRecoveryKeyID: 'key-fig',
      holdsCopy: true,
    },
    refusal: 'lock_key_exists',
  },
  {
    title: 'refuses a recovery copy made for a lock key pair that is gone',
    state: {
      currentLockKey: null,
      currentRecoveryKeyID: null,
      boundLockKey: 'digest-plum',
      boundRecoveryKeyID: 'key-fig',
      holdsCopy: false,
    },
    refusal: 'lock_key_exists',
  },
  {
    title: 'refuses a passkey that holds no lock copy',
    state: {
      currentLockKey: 'digest-plum',
      currentRecoveryKeyID: 'key-fig',
      boundLockKey: 'digest-plum',
      boundRecoveryKeyID: 'key-fig',
      holdsCopy: false,
    },
    refusal: 'no_copy',
  },
] as const)('it $title', (row) => {
  expect(pickRecoveryRefusal(row.state)).toBe(row.refusal);
});
