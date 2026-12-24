import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeNoteLinks } from './describe-note-links.ts';

interface StubNote {
  readonly title: string;
  readonly isPrivate: boolean;
  readonly linkedFrom: readonly string[];
}

function setupTest(note: StubNote) {
  // every note reads as this one, the notes that link to it included
  const stub = buildStubNixie({
    'notebook.read': {
      kind: 'found',
      note: {
        noteID: 'note-1',
        shortID: 'n1',
        title: note.title,
        body: 'It is under the blue pot.',
        tags: [],
        state: 'active',
        version: 1,
        isPrivate: note.isPrivate,
        createdAtMs: 0,
        editedAtMs: 0,
        retiredAtMs: null,
        links: [],
        linkedFrom: note.linkedFrom.map((fromNoteID, index) => ({
          linkID: `link-${String(index)}`,
          fromNoteID,
          to: { kind: 'note', noteID: 'note-1' },
          toNoteID: 'note-1',
          type: 'related',
          reason: null,
          atMs: 0,
        })),
      },
    },
  });

  return {
    describe: (type: string) =>
      describeNoteLinks({ type, id: 'note-1' }, (name, input) => runRead(stub.nixie, name, input)),
  };
}

test('it names each note that links to the one you forget, once', async () => {
  const ctx = setupTest({
    title: 'Shed keys',
    isPrivate: false,
    linkedFrom: ['note-2', 'note-3', 'note-2'],
  });

  const described = await ctx.describe('notebook.note');

  expect(described).toStrictEqual({
    lines: [{ sentence: '2 notes link to it, and stay:', items: ['Shed keys', 'Shed keys'] }],
  });
});

test('it leaves the title of a private note out', async () => {
  const ctx = setupTest({ title: 'Shed keys', isPrivate: true, linkedFrom: ['note-2'] });

  const described = await ctx.describe('notebook.note');

  expect(described).toStrictEqual({
    lines: [{ sentence: '1 note links to it, and stays:', items: ['a private note'] }],
  });
});

test.each([
  ['a note that nothing links to', 'notebook.note', []],
  ['a subject that is no note', 'garden.bed', ['note-2']],
])('it says nothing of %s', async (_name, type, linkedFrom) => {
  const ctx = setupTest({ title: 'Shed keys', isPrivate: false, linkedFrom });

  const described = await ctx.describe(type);

  expect(described).toBeNull();
});
