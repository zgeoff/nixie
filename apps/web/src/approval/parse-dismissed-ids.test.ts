import { expect, test } from 'bun:test';
import { parseDismissedIDs } from './parse-dismissed-ids';

test.each<{ name: string; text: string | null; expected: string[] }>([
  { name: 'nothing stored', text: null, expected: [] },
  { name: 'a list of IDs', text: '["a","b"]', expected: ['a', 'b'] },
  { name: 'an unterminated brace', text: '{', expected: [] },
  { name: 'JSON of another shape', text: '{"a":1}', expected: [] },
  { name: 'a list with a non-string', text: '["a",2]', expected: [] },
])('it holds $expected for $name', (row) => {
  expect([...parseDismissedIDs(row.text)]).toStrictEqual(row.expected);
});
