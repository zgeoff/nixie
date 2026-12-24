import { expect, test } from 'bun:test';
import { formatForgetQuestion } from './format-forget-question.ts';
import { buildMockReadNote } from './test-utils/build-mock-read-note.ts';
import type { ReadNote } from './types.ts';

test.each<[string, Partial<ReadNote>, string]>([
  [
    'an ordinary note',
    { versionCount: 1, linkCount: 2, linkedFromCount: 3 },
    'Forget “Spare key” for good? It goes with its 1 version and its 2 links.',
  ],
  [
    'an older version',
    { version: 4, newestVersion: 6, versionCount: 4, linkCount: 1 },
    'Forget “Spare key” for good? It goes with its 4 versions and its 1 link. You are looking at version 4, and every version goes.',
  ],
  [
    'a private note that others link to',
    { isPrivate: true, linkedFromCount: 1 },
    'Forget “Spare key” for good? It goes with its 1 version and its 0 links. 1 link from other notes stays and reads as gone.',
  ],
])('it says what a forget of %s takes', (_case, fields, expected) => {
  expect(formatForgetQuestion(buildMockReadNote(fields))).toBe(expected);
});

test('it gives neither a title nor a count for a note that the page keeps closed', () => {
  expect(formatForgetQuestion(null)).toBe(
    'Forget this note for good? It goes with all its versions and links.',
  );
});
