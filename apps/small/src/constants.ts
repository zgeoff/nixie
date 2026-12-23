// The roles every installation keeps an actor for, each with its label.
export const ROLES = {
  owner: 'you',
  host: 'the host',
  'sign-in': 'sign-in',
} as const;

// What the kernel must be told, because it has no default of its own.
export const LIMITS = {
  policyTimeoutMs: 5000,
  resultsKeptMs: 365 * 24 * 60 * 60 * 1000,
} as const;

// How long the work under way may go on once a stop is asked for, before its signals abort.
export const STOP_GRACE_MS = 30_000;
