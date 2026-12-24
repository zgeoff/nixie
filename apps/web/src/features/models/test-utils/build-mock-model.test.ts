import { expect, test } from 'bun:test';
import { buildMockModel } from './build-mock-model.ts';

test('it builds a listed model, with what you override', () => {
  const model = buildMockModel({ isYours: true, contextWindow: 50_000 });

  expect(model).toStrictEqual({
    id: 'pear-1',
    name: 'Pear 1',
    contextWindow: 50_000,
    efforts: ['medium', 'high'],
    prices: { input: 2, output: 10 },
    canPinUpstream: false,
    canLoadTools: false,
    isYours: true,
    isListed: true,
  });
});
