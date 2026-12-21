import { expect, test } from 'bun:test';
import { parseQueryWords } from './parse-query-words.ts';

test.each([
  ['splits on any whitespace', '  Book\tbefore\n dawn ', ['book', 'before', 'dawn']],
  ['keeps function words', 'the book of a day', ['the', 'book', 'of', 'a', 'day']],
  ['folds case and wide letter forms', 'ＤＵＮＥ Émile', ['dune', 'émile']],
  ['returns none for whitespace alone', ' \t ', []],
])('#parseQueryWords %s', (_name, query, expected) => {
  expect(parseQueryWords(query)).toStrictEqual(expected);
});
