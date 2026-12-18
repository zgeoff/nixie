// The roles every installation stores an actor for, each with its label. The kernel mints each one's
// ID at install.
export const NIXIE_ROLES = {
  owner: 'you',
  assistant: 'the assistant',
  host: 'the host',
  'sign-in': 'sign-in',
} as const;
