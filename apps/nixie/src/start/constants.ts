import type { ActorRole } from '@heynixie/kernel';

// The roles every installation stores an actor for. The kernel mints each one's ID at install.
export const NIXIE_ACTOR_ROLES: readonly ActorRole[] = [
  { role: 'owner', label: 'you' },
  { role: 'assistant', label: 'the assistant' },
  { role: 'host', label: 'the host' },
  { role: 'sign-in', label: 'sign-in' },
];

// The operations a host command reaches: the codes that sign a device in while nobody can.
export const HOST_CODE_OPERATIONS = ['devices.issue-operator-code'] as const;

// Reached only through the sign-in capability, never by a signed-in client.
export const SIGN_IN_OPERATIONS = ['devices.enrol', 'devices.check'] as const;

// How long nixie keeps what each action returned before it erases it.
export const RESULTS_KEPT_MS = 365 * 24 * 60 * 60 * 1000;

// How long a stop waits on each worker, and then on search, before it reports them as abandoned.
export const NIXIE_STOP_TIMEOUT_MS = 5000;
