import type { ShownProvider } from '../types.ts';
import { buildMockModel } from './build-mock-model.ts';

// A provider that nixie lists. It takes a pasted key.
export function buildMockProvider(overrides: Partial<ShownProvider> = {}): ShownProvider {
  return {
    id: 'orchard',
    name: 'The orchard',
    connect: 'paste',
    isPlainHTTP: false,
    purposes: [
      {
        id: 'conversation',
        origin: 'https://orchard.test',
        disclosure: 'Send the conversation and attachments.',
        allowOperation: 'models.allow',
        models: [],
      },
    ],
    asks: 'Paste the key of the orchard.',
    credentialName: 'API key',
    pricesFrom: '2027-03-01',
    models: [buildMockModel()],
    ...overrides,
  };
}
