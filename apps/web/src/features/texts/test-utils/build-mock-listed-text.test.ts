import { expect, test } from 'bun:test';
import { buildMockListedText } from './build-mock-listed-text.ts';

test('it builds a text that arrived, with what the test changes', () => {
  expect(buildMockListedText({ body: 'Seeds are in' })).toStrictEqual({
    textID: 'text-1',
    from: '+15550100001',
    body: 'Seeds are in',
    atMs: 1_800_000_000_000,
  });
});
