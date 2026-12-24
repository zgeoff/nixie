import { expect, test } from 'bun:test';
import { collectShownProviders } from './collect-shown-providers.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';

test('it puts a provider that ended or refused its key above the others', () => {
  const shown = collectShownProviders([
    buildMockProvider({ id: 'orchard', state: 'connected' }),
    buildMockProvider({ id: 'meadow', state: 'ended' }),
    buildMockProvider({ id: 'pond', state: 'not-connected' }),
    buildMockProvider({ id: 'shed', state: 'key-refused' }),
  ]);

  expect(shown.map((provider) => provider.id)).toStrictEqual(['meadow', 'shed', 'orchard', 'pond']);
});
