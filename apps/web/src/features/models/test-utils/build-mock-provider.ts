import type { ShownProvider } from '../types.ts';

// A provider that nixie lists and that isn't connected. It takes a pasted key.
export function buildMockProvider(overrides: Partial<ShownProvider> = {}): ShownProvider {
  return {
    id: 'orchard',
    name: 'The orchard',
    state: 'not-connected',
    connect: 'paste',
    account: null,
    signIn: null,
    isPlainHTTP: false,
    fingerprint: null,
    lastDay: null,
    asks: 'Paste the key of the orchard.',
    pricesFrom: '2027-03-01',
    models: [
      {
        id: 'pear-1',
        name: 'Pear 1',
        contextWindow: 100_000,
        efforts: ['medium', 'high'],
        prices: { input: 2, output: 10 },
        canPinUpstream: false,
      },
    ],
    ...overrides,
  };
}
