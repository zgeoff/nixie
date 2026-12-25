import type { ShownProvider } from '../types.ts';
import { buildMockModel } from './build-mock-model.ts';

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
    warning: null,
    cap: null,
    asks: 'Paste the key of the orchard.',
    pricesFrom: '2027-03-01',
    models: [buildMockModel()],
    ...overrides,
  };
}
