import type { ShownConnection } from '../types.ts';

export function buildMockConnection(overrides: Partial<ShownConnection> = {}): ShownConnection {
  return {
    connectionID: 'grove',
    label: 'Grove',
    provider: 'orchard',
    revision: 1,
    state: 'connected',
    account: null,
    signIn: null,
    fingerprint: '3f9a11c2',
    lastDay: null,
    permissions: [],
    catalogues: [],
    choices: [],
    ...overrides,
  };
}
