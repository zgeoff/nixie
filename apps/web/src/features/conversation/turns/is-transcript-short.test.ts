import { expect, test } from 'bun:test';
import { isTranscriptShort } from './is-transcript-short.ts';

test.each([
  ['a full read that starts after the oldest message', [2000, 3000], 1000, true],
  ['a full read that starts in the same millisecond as it', [1000, 3000], 1000, true],
  ['a full read that starts before it', [900, 3000], 1000, false],
  ['a read of every record there is', [2000], 1000, false],
  ['no record', [], 1000, false],
  ['a full read before any message loaded', [2000, 3000], undefined, false],
])('it answers whether %s left out records', (_title, times, oldestMessageAtMs, expected) => {
  const records = times.map((atMs) => ({ atMs }));

  expect(isTranscriptShort(records, 2, oldestMessageAtMs)).toBe(expected);
});
