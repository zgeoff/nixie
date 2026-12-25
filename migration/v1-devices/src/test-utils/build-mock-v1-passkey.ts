import type { V1Passkey } from '../types.ts';

// A live v1 passkey that a code from the host allowed, never used and with no record of its start.
export function buildMockV1Passkey(overrides: Partial<V1Passkey> = {}): V1Passkey {
  return {
    passkeyID: 'aaaaaaaa-0000-4000-8000-0000000000c1',
    credentialID: 'c2hlZC1rZXk',
    publicKey: new Uint8Array([165, 1, 2, 250]),
    origin: 'https://nixie.example',
    signCount: 0,
    isBackedUp: false,
    label: 'Shed laptop',
    authorizedBy: 'code',
    registeredAtMs: Date.parse('2026-01-10T09:00:00Z'),
    lastUsedAtMs: null,
    revokedAtMs: null,
    registeredSequence: null,
    revokedSequence: null,
    revokedBy: null,
    ...overrides,
  };
}
