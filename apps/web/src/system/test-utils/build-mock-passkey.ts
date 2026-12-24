import type { OutputOf } from '@heynixie/contract';

type Passkey = OutputOf<'devices.list-passkeys'>[number];

// A live passkey that a code from the host allowed, on one device, which nothing locked needs.
export function buildMockPasskey(overrides: Partial<Passkey> = {}): Passkey {
  return {
    passkeyID: 'passkey-1',
    label: 'Phone',
    isSynced: false,
    allowedBy: 'host-code',
    addedAtMs: 1_800_000_000_000,
    lastUsedAtMs: null,
    endedAtMs: null,
    neededFor: [],
    ...overrides,
  };
}
