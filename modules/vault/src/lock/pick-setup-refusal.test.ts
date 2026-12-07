import { expect, test } from 'bun:test';
import { pickSetupRefusal } from './pick-setup-refusal';

test.each([
  {
    title: 'allows a first setup that brings a public key into a vault with none',
    state: {
      currentLockKey: null,
      boundLockKey: null,
      hasPublicKey: true,
      holdsCopy: false,
      otherCopyCount: 0,
    },
    refusal: null,
  },
  {
    title: 'refuses a public key for a vault that has a lock key pair',
    state: {
      currentLockKey: 'digest-plum',
      boundLockKey: null,
      hasPublicKey: true,
      holdsCopy: false,
      otherCopyCount: 1,
    },
    refusal: 'lock_key_exists',
  },
  {
    title: 'refuses a public key on a challenge that returned a lock key pair',
    state: {
      currentLockKey: null,
      boundLockKey: 'digest-plum',
      hasPublicKey: true,
      holdsCopy: false,
      otherCopyCount: 0,
    },
    refusal: 'lock_key_exists',
  },
  {
    title: 'allows a first copy for the lock key pair that the challenge returned',
    state: {
      currentLockKey: 'digest-plum',
      boundLockKey: 'digest-plum',
      hasPublicKey: false,
      holdsCopy: false,
      otherCopyCount: 1,
    },
    refusal: null,
  },
  {
    title: 'refuses a copy made for a lock key pair that another one replaced',
    state: {
      currentLockKey: 'digest-pear',
      boundLockKey: 'digest-plum',
      hasPublicKey: false,
      holdsCopy: false,
      otherCopyCount: 1,
    },
    refusal: 'lock_key_exists',
  },
  {
    title: 'refuses a copy made for a lock key pair that is gone',
    state: {
      currentLockKey: null,
      boundLockKey: 'digest-plum',
      hasPublicKey: false,
      holdsCopy: false,
      otherCopyCount: 0,
    },
    refusal: 'lock_key_exists',
  },
  {
    title: 'refuses a copy for a lock key pair made after a challenge that returned none',
    state: {
      currentLockKey: 'digest-plum',
      boundLockKey: null,
      hasPublicKey: false,
      holdsCopy: false,
      otherCopyCount: 1,
    },
    refusal: 'lock_key_exists',
  },
  {
    title: 'refuses a copy with no public key while the vault has no lock key pair',
    state: {
      currentLockKey: null,
      boundLockKey: null,
      hasPublicKey: false,
      holdsCopy: false,
      otherCopyCount: 0,
    },
    refusal: 'no_lock_key',
  },
  {
    title: 'allows a replacement while another live passkey holds a copy',
    state: {
      currentLockKey: 'digest-plum',
      boundLockKey: 'digest-plum',
      hasPublicKey: false,
      holdsCopy: true,
      otherCopyCount: 1,
    },
    refusal: null,
  },
  {
    title: 'refuses a replacement of the only copy',
    state: {
      currentLockKey: 'digest-plum',
      boundLockKey: 'digest-plum',
      hasPublicKey: false,
      holdsCopy: true,
      otherCopyCount: 0,
    },
    refusal: 'last_copy',
  },
] as const)('it $title', (row) => {
  expect(pickSetupRefusal(row.state)).toBe(row.refusal);
});
