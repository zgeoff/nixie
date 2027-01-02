import { expect, test } from 'bun:test';
import { buildChoice } from './build-choice.ts';

test('it drops upstream and cache settings when only the account changes', () => {
  const current = {
    connectionID: 'grove',
    provider: 'orchard',
    model: 'pear-1',
    effort: 'high',
    cacheFor: 'hour' as const,
    upstream: 'saplings',
  };

  const picked = { connectionID: 'row', provider: 'orchard', model: 'pear-1', effort: 'medium' };

  expect(buildChoice(current, picked)).toStrictEqual(picked);
});

test.each([
  [
    'keeps the cache time and the upstream when only the effort changes',
    { provider: 'orchard', model: 'pear-1', effort: 'high' },
    {
      provider: 'orchard',
      model: 'pear-1',
      effort: 'high',
      cacheFor: 'hour' as const,
      upstream: 'grove',
    },
  ],
  [
    'drops them when the model changes',
    { provider: 'orchard', model: 'plum-2', effort: 'medium' },
    { provider: 'orchard', model: 'plum-2', effort: 'medium' },
  ],
])('it %s', (_name, picked, choice) => {
  const current = {
    provider: 'orchard',
    model: 'pear-1',
    effort: 'medium',
    cacheFor: 'hour' as const,
    upstream: 'grove',
  };

  expect(buildChoice(current, picked)).toStrictEqual(choice);
});
