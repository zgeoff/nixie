import { expect, test } from 'bun:test';
import { buildFakeKeywordIndex } from './build-fake-keyword-index.ts';

test('it ranks keys by how many query words they hold, leaving out excluded words and keys', () => {
  const index = buildFakeKeywordIndex();

  index.set('two', ['Beans', 'peas']);
  index.set('one', ['beans']);
  index.set('hidden', ['beans', 'peas']);
  index.set('gone', ['peas']);
  index.remove('gone');

  expect(
    index.readMatches(['beans', 'peas', 'Robin'], {
      limit: 5,
      excludedKeys: ['hidden'],
      excludedWords: ['robin'],
    }),
  ).toStrictEqual([
    { key: 'two', score: 2 },
    { key: 'one', score: 1 },
  ]);
});

test('it matches only keys that hold every query word left after the excluded words', () => {
  const index = buildFakeKeywordIndex();

  index.set('both', ['beans', 'peas']);
  index.set('beans', ['beans']);

  expect(
    index.readMatches(['beans', 'peas', 'Robin'], {
      limit: 5,
      excludedWords: ['robin'],
      isEveryWord: true,
    }),
  ).toStrictEqual([{ key: 'both', score: 2 }]);
});
