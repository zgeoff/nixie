import type { Impact } from '@heynixie/kernel';

export const DEVICES_SERVICE = 'devices';
export const SESSION_SUBJECT_TYPE = 'devices.session';
export const CODE_SUBJECT_TYPE = 'devices.code';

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
] as const;

// v1's numbers: a code works for 15 minutes, and a session lapses after 30 days unused.
export const CODE_LIFETIME_MS = 15 * 60 * 1000;
export const SESSION_IDLE_MS = 30 * 24 * 60 * 60 * 1000;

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
