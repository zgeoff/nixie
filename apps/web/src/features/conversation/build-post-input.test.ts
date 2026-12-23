import { expect, test } from 'bun:test';
import { buildPostInput } from './build-post-input.ts';

test('it posts the files, the zone and the time you wrote the message', () => {
  expect(
    buildPostInput({
      about: null,
      text: 'Prune the figs',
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
