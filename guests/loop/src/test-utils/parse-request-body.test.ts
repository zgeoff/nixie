import { expect, test } from 'bun:test';
import { parseRequestBody } from './parse-request-body';

test('it parses a JSON object body', () => {
  expect(parseRequestBody('{"model":"gpt-6.2-sol","store":false}')).toStrictEqual({
    model: 'gpt-6.2-sol',
    store: false,
  });
});

test.each([
  { name: 'a JSON array', text: '[1]' },
  { name: 'text that is not JSON', text: 'kale' },
  { name: 'no body', text: undefined },
])('it throws for $name', (row) => {
  expect(() => parseRequestBody(row.text)).toThrow();
});
