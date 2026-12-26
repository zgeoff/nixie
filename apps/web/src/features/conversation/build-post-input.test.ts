import { expect, test } from 'bun:test';
import { buildPostInput } from './build-post-input.ts';

test('it posts the files, the zone and the time you wrote the message', () => {
  expect(
    buildPostInput({
      about: null,
      text: 'Prune the figs',
      pasted: [],
      files: ['file-1'],
      zone: 'Europe/Lisbon',
      writtenAtMs: 1_799_999_000_000,
    }),
  ).toStrictEqual({
    text: 'Prune the figs',
    files: ['file-1'],
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_799_999_000_000,
  });
});

test('it names no files for a message that has none', () => {
  expect(
    buildPostInput({
      about: null,
      text: 'Prune the figs',
      pasted: [],
      files: [],
      zone: 'Europe/Lisbon',
      writtenAtMs: 1_799_999_000_000,
    }),
  ).toStrictEqual({
    text: 'Prune the figs',
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_799_999_000_000,
  });
});

test('it names the parts of the text that you pasted or dropped', () => {
  expect(
    buildPostInput({
      about: null,
      text: 'Prune the figs',
      pasted: [{ start: 6, end: 14, source: 'dropped' }],
      files: [],
      zone: 'Europe/Lisbon',
      writtenAtMs: 1_799_999_000_000,
    }),
  ).toStrictEqual({
    text: 'Prune the figs',
    pasted: [{ start: 6, end: 14, source: 'dropped' }],
    zone: 'Europe/Lisbon',
    writtenAtMs: 1_799_999_000_000,
  });
});
