import { expect, test } from 'bun:test';
import { buildWordIndex } from './build-word-index.ts';

test('it ranks the key that holds more of the query words first', () => {
  const index = buildWordIndex();

  index.set('kettle', ['the', 'kettle', 'whistles']);
  index.set('teapot', ['the', 'teapot', 'kettle', 'whistles']);

  expect(index.readMatches(['Teapot', 'kettle'], { limit: 5 })).toStrictEqual([
    { key: 'teapot', score: 10 },
    { key: 'kettle', score: 5 },
  ]);
});

test('it scores a word with its own score in place of 5, in any case', () => {
  const index = buildWordIndex({ Kettle: 6.4 });

  index.set('kettle', ['kettle', 'whistles']);

  expect(index.readMatches(['KETTLE', 'whistles'], { limit: 5 })).toStrictEqual([
    { key: 'kettle', score: 11.4 },
  ]);
});

test('it leaves out excluded words, excluded keys and scores under the floor', () => {
  const index = buildWordIndex();

  index.set('kettle', ['kettle', 'robin']);
  index.set('teapot', ['teapot', 'kettle', 'robin']);
  index.set('mug', ['mug', 'robin']);

  expect(
    index.readMatches(['kettle', 'robin'], {
      limit: 5,
      minScore: 5,
      excludedWords: ['Robin'],
      excludedKeys: ['teapot'],
    }),
  ).toStrictEqual([{ key: 'kettle', score: 5 }]);
});

test('it forgets a removed key', () => {
  const index = buildWordIndex();

  index.set('kettle', ['kettle']);
  index.remove('kettle');

  expect(index.readMatches(['kettle'], { limit: 5 })).toStrictEqual([]);
});
