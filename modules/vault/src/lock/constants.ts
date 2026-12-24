import type { Impact } from '@heynixie/kernel';

// A lock decides what a passkey opens, so each change of one widens access.
export const LOCK_IMPACT: Impact = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: true,
};

// How long the key of a tap stays with its action.
export const TAP_KEY_LIFETIME_MS = 120_000;
export const LOCK_SUBJECT_TYPE = 'vault.lock';

export const LOCK_KINDS = {
  setUp: 'vault.lock-set-up',
  recoveryCopySet: 'vault.recovery-copy-set',
  copyAdded: 'vault.lock-copy-added',
  made: 'vault.lock-made',
} as const;
