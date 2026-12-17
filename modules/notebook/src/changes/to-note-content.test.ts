import { expect, test } from 'bun:test';
import { toNoteContent } from './to-note-content.ts';

test('it trims the title and keeps tags lowercased, trimmed and without repeats', () => {
  expect(
    toNoteContent({
      title: ' Hedge ',
      body: ' Cut in May. ',
      tags: ['Garden', ' garden', 'Tools'],
    }),
  ).toStrictEqual({
    title: 'Hedge',
    body: ' Cut in May. ',
    tags: ['garden', 'tools'],
    isPrivate: false,
  });
});

test('it keeps a note private when asked', () => {
  expect(toNoteContent({ title: 'Gift', body: 'A kite.', isPrivate: true })).toStrictEqual({
    title: 'Gift',
    body: 'A kite.',
    tags: [],
    isPrivate: true,
  });
});
