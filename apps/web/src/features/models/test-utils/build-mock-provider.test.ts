import { expect, test } from 'bun:test';
import { buildMockProvider } from './build-mock-provider.ts';

test('it builds a provider, with what the test gives over it', () => {
  expect(buildMockProvider({ name: 'The meadow' })).toMatchObject({
    id: 'orchard',
    name: 'The meadow',
    purposes: [{ id: 'conversation' }],
  });
});
