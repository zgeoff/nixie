import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeNoteLinks } from './describe-note-links.ts';
import { buildMockReadNote } from './test-utils/build-mock-read-note.ts';

function setupTest(
  notes: OutputOf<'notebook.list-linking'>['notes'],
  note: OutputOf<'notebook.read'> = buildMockReadNote(),
) {
  const stub = buildStubNixie({ 'notebook.read': note, 'notebook.list-linking': { notes } });

  return {
    calls: stub.calls,
    describe: (type: string) =>
      describeNoteLinks({ type, id: 'record-1' }, (name, input) =>
        runRead(stub.nixie, name, input),
      ),
  };
}

test('it lists the notes that link to what you forget, and gives a private one no title', async () => {
  const ctx = setupTest([
    { kind: 'note', noteID: 'note-2', title: 'Shed keys', types: ['cites'] },
    { kind: 'private' },
    { kind: 'note', noteID: 'note-3', title: null, types: ['related'] },
  ]);

  const described = await ctx.describe('memory.item');

  expect(described).toStrictEqual({
    lines: [
      {
        sentence: '3 notes link to it. Their links stay, and read as gone:',
        items: ['Shed keys', 'a private note', "a note that can't be read"],
      },
    ],
  });
});

test('it names nothing that links to a private note', async () => {
  const ctx = setupTest(
    [{ kind: 'note', noteID: 'note-2', title: 'Shed keys', types: ['cites'] }],
    {
      kind: 'private',
      noteID: 'record-1',
    },
  );

  const described = await ctx.describe('notebook.note');

  expect(described).toBeNull();
  expect(ctx.calls.map((call) => call.operation)).toStrictEqual(['notebook.read']);
});

test('it says nothing of a record that no note links to', async () => {
  const ctx = setupTest([]);

  await expect(ctx.describe('threads.message')).resolves.toBeNull();
});
