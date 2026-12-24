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
export const LOCK_SUBJECT_TYPE = 'secrets.lock';

// The projection whose rows say which secrets are locked.
export const SECRETS_PROJECTION_NAME = 'secret-secrets';

export const LOCK_KINDS = {
  setUp: 'secrets.lock-set-up',
  recoveryCopySet: 'secrets.recovery-copy-set',
  copyAdded: 'secrets.lock-copy-added',
  made: 'secrets.lock-made',
} as const;
