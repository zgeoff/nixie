import type { Impact } from '@heynixie/kernel';

export const DEVICES_SERVICE = 'devices';
export const SESSION_SUBJECT_TYPE = 'devices.session';
export const CODE_SUBJECT_TYPE = 'devices.code';
export const PASSKEY_SUBJECT_TYPE = 'devices.passkey';

// The one subject of every refusal of a token nixie never issued, so guesses add no subjects.
export const UNKNOWN_TOKEN_SUBJECT = { type: 'devices.unknown-token', id: 'any' } as const;

export const DEVICE_EVENT_KINDS = [
  'devices.code-issued',
  'devices.code-replaced',
  'devices.code-ended',
  'devices.enrolled',
  'devices.token-replaced',
  'devices.renamed',
  'devices.used',
  'devices.token-refused',
  'devices.revoked',
  'devices.passkey-added',
  'devices.passkey-used',
  'devices.passkey-ended',
  'devices.locked',
  'devices.unlocked',
  'devices.auto-lock-set',
  'devices.input-seen',
] as const;

// A code works for 15 minutes, and a session lapses after 30 days unused.
export const CODE_LIFETIME_MS = 15 * 60 * 1000;
export const SESSION_IDLE_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_PASSKEYS = 10;

// How long one tap covers the widenings in the browser it was given in, unless a distribution says.
export const DEFAULT_PASSKEY_WINDOW_MINUTES = 10;

// How long the options for a tap or a new passkey work.
export const CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;

// How many of them one session can have open. Asking for one more ends its oldest.
export const MAX_SESSION_CHALLENGES = 20;

// How long a browser may go untouched before it locks itself.
export const MIN_AUTO_LOCK_MINUTES = 1;
export const MAX_AUTO_LOCK_MINUTES = 24 * 60;

// The last input is stored at most this often, so a restart locks a browser at most this much early.
export const INPUT_STORED_EVERY_MS = 60 * 1000;

// A session records its use at most once an hour, so a busy client writes few events.
export const USED_INTERVAL_MS = 60 * 60 * 1000;

// A refused token is recorded at most once an hour for each ended session, and once an hour for all
// the tokens nixie never issued, so a stranger who guesses can't fill the log.
export const REFUSED_INTERVAL_MS = 60 * 60 * 1000;

// Reads change nothing the owner sees.
export const READ_IMPACT: Impact = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

// A code lets one more device in, so issuing one widens access. Enrolling with it uses the access
// the owner granted when the code was issued, so enrol widens nothing again.
export const CODE_IMPACT: Impact = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: true,
};

export const SESSION_IMPACT: Impact = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
};

export const RENAME_IMPACT: Impact = {
  changesData: true,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

export const PASSKEY_IMPACT: Impact = {
  changesData: true,
  undoable: false,
  destinations: [],
  widensAccess: false,
};
