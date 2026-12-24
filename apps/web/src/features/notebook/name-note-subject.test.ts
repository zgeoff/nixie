import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameNoteSubject } from './name-note-subject.ts';
import { buildMockReadNote } from './test-utils/build-mock-read-note.ts';

test.each<[string, OutputOf<'notebook.read'>, string]>([
  ['a note', buildMockReadNote(), 'the note “Spare key”'],
  ['a private note', { kind: 'private', noteID: 'note-1' }, 'a private note'],
  [
    'a damaged note',
    { kind: 'damaged', noteID: 'note-1', isPrivate: false },
    "a note that can't be read",
  ],
])('it names %s', async (_case, answer, expected) => {
  const stub = buildStubNixie({ 'notebook.read': answer });

  const name = await nameNoteSubject({ type: 'notebook.note', id: 'note-1' }, (operation, input) =>
    runRead(stub.nixie, operation, input),
  );

  expect({ name, asked: stub.calls[0]?.input }).toStrictEqual({
    name: expected,
    asked: { noteID: 'note-1' },
  });
});

test('it names no note that is forgotten', async () => {
  const stub = buildStubNixie(
    {},
    {
      'notebook.read': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'not-found' },
        sentence: 'There is no note with that ID.',
      },
    },
  );

  await expect(
    nameNoteSubject({ type: 'notebook.note', id: 'note-1' }, (operation, input) =>
      runRead(stub.nixie, operation, input),
    ),
  ).resolves.toBeNull();
});

test('it throws when the note could not be read, so the page tries again', async () => {
  const stub = buildStubNixie(
    {},
    { 'notebook.read': { kind: 'failed', actionID: 'action-1', reason: 'The disk is full.' } },
  );

  await expect(
    nameNoteSubject({ type: 'notebook.note', id: 'note-1' }, (operation, input) =>
      runRead(stub.nixie, operation, input),
    ),
  ).rejects.toThrow();
});
