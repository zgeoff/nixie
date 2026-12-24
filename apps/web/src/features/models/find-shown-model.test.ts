import { expect, test } from 'bun:test';
import { findShownModel } from './find-shown-model.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';

test('it finds the model that a choice names', () => {
  const found = findShownModel([buildMockProvider()], { provider: 'orchard', model: 'pear-1' });

  expect([found?.provider.name, found?.model.name]).toStrictEqual(['The orchard', 'Pear 1']);
});

test.each([
  { provider: 'orchard', model: 'plum-2' },
  { provider: 'meadow', model: 'pear-1' },
])('it returns null for %j, which no provider offers', (choice) => {
  expect(findShownModel([buildMockProvider()], choice)).toBeNull();
});
