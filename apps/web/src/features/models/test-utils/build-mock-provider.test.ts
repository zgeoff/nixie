import { expect, test } from 'bun:test';
import { buildMockProvider } from './build-mock-provider.ts';

test('it builds a provider that is not connected, with what the test gives over it', () => {
  expect(buildMockProvider({ name: 'The meadow' })).toMatchObject({
    id: 'orchard',
    name: 'The meadow',
    state: 'not-connected',
  });
});
