import { expect, test } from 'bun:test';
import { formatNoteLink } from './format-note-link.ts';

test('it links to the other note of a link this note made', () => {
  const link = {
    linkID: 'link-1',
    fromNoteID: 'note-a',
    to: { kind: 'note' as const, noteID: 'note-b' },
    toNoteID: 'note-b',
    type: 'cites' as const,
    reason: 'the frost dates',
    atMs: 1,
  };

  expect(formatNoteLink(link, 'note-a')).toStrictEqual({
    text: 'This note cites another note: the frost dates',
    noteID: 'note-b',
  });
});

test('it links back to the note that made a link to this one', () => {
  const link = {
    linkID: 'link-1',
    fromNoteID: 'note-b',
    to: { kind: 'note' as const, noteID: 'note-a' },
    toNoteID: 'note-a',
    type: 'supersedes' as const,
    reason: null,
    atMs: 1,
  };

  expect(formatNoteLink(link, 'note-a')).toStrictEqual({
    text: 'A note supersedes this one',
    noteID: 'note-b',
  });
});

test('it names a link to a conversation event with nothing to follow', () => {
  const link = {
    linkID: 'link-1',
    fromNoteID: 'note-a',
    to: { kind: 'event' as const, eventID: 'event-9' },
    toNoteID: null,
    type: 'related' as const,
    reason: null,
    atMs: 1,
  };

  expect(formatNoteLink(link, 'note-a')).toStrictEqual({
    text: 'This note relates to a conversation event',
    noteID: null,
  });
});
