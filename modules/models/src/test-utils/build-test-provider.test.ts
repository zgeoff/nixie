import { expect, test } from 'bun:test';
import { buildTestProvider } from './build-test-provider.ts';

test('it builds a provider with one priced model at a site of its own', () => {
  const provider = buildTestProvider({ id: 'orchard' });

  expect({
    reaches: provider.reaches,
    profile: provider.buildProfile({ provider: 'orchard', model: 'pear-1', effort: 'high' }),
    price: provider.findPrice('pear-1', {
      inputTokens: 1_000_000,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 100_000,
    }),
  }).toStrictEqual({
    reaches: { origin: 'https://orchard.test' },
    profile: { provider: 'orchard', model: 'pear-1', effort: 'high' },
    price: 3,
  });
});
