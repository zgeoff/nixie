import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseNoteContent } from './parse-note-content.ts';

test.each([['notebook.note-written' as const], ['notebook.note-edited' as const]])(
  'it reads the content of %s, and drops a field it does not know',
  (kind) => {
    const content = parseNoteContent(kind, {
      body: {
        title: 'Seed swap',
        body: 'Bring the peas.',
        tags: ['seeds'],
        isPrivate: true,
        hue: 1,
      },
      stale: true,
    });

    expect(content).toStrictEqual({
      title: 'Seed swap',
      body: 'Bring the peas.',
      tags: ['seeds'],
      isPrivate: true,
    });
  },
);

test.each([
  ['notebook.note-written' as const, {}, 'body'],
  [
    'notebook.note-written' as const,
    { body: { body: '', tags: [], isPrivate: false } },
    'body.title',
  ],
  [
    'notebook.note-edited' as const,
    { body: { title: 'Peas', body: '', tags: [] } },
    'body.isPrivate',
  ],
  [
    'notebook.note-edited' as const,
    { body: { title: 'Peas', body: '', tags: ['seeds', 4], isPrivate: false } },
    'body.tags.1',
  ],
])('it refuses %s with %o, and names the field', (kind, payload, field) => {
  expect(() => parseNoteContent(kind, payload)).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});
