import { expect, test } from 'bun:test';
import { toModelOrigin } from './to-model-origin.ts';

test.each([
  ['greenhouse', 'https://models.garden.test'],
  ['orchard', 'https://orchard.garden.test'],
])('it gives the origin of the provider %s', (provider, origin) => {
  expect(toModelOrigin(provider)).toBe(origin);
});
