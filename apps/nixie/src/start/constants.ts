// The roles every installation stores an actor for, each with its label. The kernel mints each one's
// ID at install.
export const NIXIE_ROLES = {
  owner: 'you',
  assistant: 'the assistant',
  host: 'the host',
  'sign-in': 'sign-in',
} as const;

// A year, as v1 kept them.
export const RESULTS_KEPT_MS = 365 * 24 * 60 * 60 * 1000;
