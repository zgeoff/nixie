import { expect, test } from 'bun:test';
import { parseNext } from './parse-next.ts';

test('it reads what came of a replay', () => {
  expect(parseNext('{"kind":"stuck"}')).toStrictEqual({ kind: 'stuck' });
});

test.each([
  [
    'a count that is no whole number',
    '{"kind":"wants","calls":[{"operation":"a","count":0.5,"input":{}}],"end":null}',
  ],
  ['no JSON', 'peas'],
  [
    'a value that nests too deep',
    `{"kind":"ended","end":{"kind":"returned","value":${'['.repeat(50_000)}${']'.repeat(50_000)}}}`,
  ],
])('it takes %s for a child that broke', (_what, text) => {
  expect(parseNext(text)).toStrictEqual({ kind: 'broke' });
});
