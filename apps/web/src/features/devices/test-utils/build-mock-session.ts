import type { Session } from '../types.ts';

// A browser signed in with a code from the host, open and not the one in use.
export function buildMockSession(overrides: Partial<Session> = {}): Session {
  return {
    sessionID: 'session-1',
    sessionKind: 'app',
    deviceName: 'Laptop',
    createdAtMs: 1_800_000_000_000,
    lastUsedAtMs: 1_800_000_000_000,
    isThisOne: false,
    issuedOn: null,
    lock: 'open',
    ...overrides,
  };
}
