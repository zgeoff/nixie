import { expect, test } from 'bun:test';
import { buildMockV1PlaceSource } from './build-mock-v1-place-source.ts';

test('it holds the words of a record and the rule that lists the blocked places', () => {
  const source = buildMockV1PlaceSource([], ['shop.example'], { 6: { name: 'Sam' } });

  expect(source).toMatchObject({
    records: [{ sequence: 6, fields: { name: 'Sam' } }, { fields: null }, { fields: null }],
    blockRules: [{ rule: '{"outcome":"deny","destinations":["shop.example"]}' }],
  });
});

test('it holds no rule when nothing is blocked', () => {
  expect(buildMockV1PlaceSource([]).blockRules).toStrictEqual([]);
});
