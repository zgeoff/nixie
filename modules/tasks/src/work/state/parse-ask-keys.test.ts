import { expect, test } from 'bun:test';
import { parseAskKeys } from './parse-ask-keys.ts';

test('it reads the keys of a question that was asked twice', () => {
  expect(parseAskKeys('["action-1","action-2"]')).toStrictEqual(['action-1', 'action-2']);
});

test('it throws for a column that holds no keys', () => {
  expect(() => parseAskKeys('{}')).toThrow();
});
