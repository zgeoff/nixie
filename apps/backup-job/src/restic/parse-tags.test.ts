import { expect, test } from 'bun:test';
import { formatTags } from './format-tags.ts';
import { parseTags } from './parse-tags.ts';

test('it reads back the mark that the tags were written from, in any order', () => {
  const mark = {
    publish: 7,
    logSeq: 4183,
    copyID: '1b2c-3d',
    set: 12,
    why: 'forget' as const,
    lines: [
      { lineID: 'a1-b2', fromSeq: 0 },
      { lineID: 'c3-d4', fromSeq: 90 },
    ],
  };

  expect(parseTags(formatTags(mark).toReversed())).toStrictEqual(mark);
});

test('it distinguishes paired copies from legacy snapshots without relying on the date', () => {
  const tags = ['seq-1', 'copy-a', 'set-1', 'why-asked', 'line-0-0-first'];
  const mark = parseTags(['paired-publish-3', ...tags]);

  expect(mark).toMatchObject({ paired: true, publish: 3 });
  expect(parseTags(['publish-3', 'paired-publish-3', ...tags])).toBeNull();
});

test.each([
  ['with no tag', []],
  ['without a publish number', ['seq-1', 'copy-a', 'set-1', 'why-asked', 'line-0-0-first']],
  [
    'with two publish numbers',
    ['publish-1', 'publish-2', 'seq-1', 'copy-a', 'set-1', 'why-asked', 'line-0-0-first'],
  ],
  [
    'without its first line',
    ['publish-1', 'seq-1', 'copy-a', 'set-1', 'why-asked', 'line-1-9-second'],
  ],
  ['without a line', ['publish-1', 'seq-1', 'copy-a', 'set-1', 'why-asked']],
  ['without a set number', ['publish-1', 'seq-1', 'copy-a', 'why-asked', 'line-0-0-first']],
  [
    'with a reason that no copy has',
    ['publish-1', 'seq-1', 'copy-a', 'set-1', 'why-spite', 'line-0-0-first'],
  ],
])('it reads no mark from a snapshot %s', (_name, tags) => {
  expect(parseTags(tags)).toBeNull();
});
