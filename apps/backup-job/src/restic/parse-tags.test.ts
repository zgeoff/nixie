import { expect, test } from 'bun:test';
import { formatTags } from './format-tags.ts';
import { parseTags } from './parse-tags.ts';

test('it reads back the mark that the tags were written from, in any order', () => {
  const mark = {
    publish: 7,
    logSeq: 4183,
    copyID: '1b2c-3d',
    lines: [
      { lineID: 'a1-b2', fromSeq: 0 },
      { lineID: 'c3-d4', fromSeq: 90 },
    ],
  };

  expect(parseTags(formatTags(mark).toReversed())).toStrictEqual(mark);
});

test.each([
  ['with no tag', []],
  ['without a publish number', ['seq-1', 'copy-a', 'line-0-0-first']],
  ['with two publish numbers', ['publish-1', 'publish-2', 'seq-1', 'copy-a', 'line-0-0-first']],
  ['without its first line', ['publish-1', 'seq-1', 'copy-a', 'line-1-9-second']],
  ['without a line', ['publish-1', 'seq-1', 'copy-a']],
])('it reads no mark from a snapshot %s', (_name, tags) => {
  expect(parseTags(tags)).toBeNull();
});
