import { expect, test } from 'bun:test';
import type { NoteIDInput, NoteView } from '../types.ts';
import { presentNotebookCall } from './present-notebook-call.ts';

function setupTest() {
  const note: NoteView = {
    noteID: 'n-1',
    shortID: null,
    state: 'active',
    version: 2,
    title: 'Bike service',
    body: 'Book the chain swap',
    tags: [],
    isPrivate: false,
    createdAtMs: 1,
    editedAtMs: 2,
    retiredAtMs: null,
    links: [],
    linkedFrom: [],
  };

  // The owner reads n-1; any other note reads as missing, as a private one does.
  const readNote = (_name: 'notebook.read', input: NoteIDInput) =>
    Promise.resolve({
      kind: 'done' as const,
      value:
        input.noteID === 'n-1' ? { kind: 'found' as const, note } : { kind: 'not-found' as const },
    });

  return { readNote };
}

test('it shows the new title and text of an edit to a note the owner reads', async () => {
  const ctx = setupTest();

  const card = await presentNotebookCall(
    'notebook.edit',
    { noteID: 'n-1', title: 'Bike', body: 'Done' },
    ctx.readNote,
  );

  expect(card).toStrictEqual({
    sentence: 'Change the note “Bike service”',
    fields: [
      { label: 'New title', value: 'Bike' },
      { label: 'New text', value: 'Done' },
    ],
    approveLabel: 'Change note',
    drawnFrom: 'active at version 2',
  });
});

test('it shows none of the new words of an edit that makes a note private', async () => {
  const ctx = setupTest();

  const card = await presentNotebookCall(
    'notebook.edit',
    { noteID: 'n-1', body: 'Secret words', isPrivate: true },
    ctx.readNote,
  );

  expect(card).toStrictEqual({
    sentence: 'Change the note “Bike service” and make it private',
    fields: [],
    approveLabel: 'Change note',
    drawnFrom: 'active at version 2',
  });
});

test.each([
  {
    name: 'a retire of a note the owner reads',
    operation: 'notebook.retire',
    input: { noteID: 'n-1' },
    sentence: 'Retire the note “Bike service”',
  },
  {
    name: 'a forget of a note the owner cannot read',
    operation: 'notebook.forget',
    input: { noteID: 'n-2', version: 1 },
    sentence: "Forget a note you can't read: it is private, or gone",
  },
  {
    name: 'a forget of the version the owner sees',
    operation: 'notebook.forget',
    input: { noteID: 'n-1', version: 2 },
    sentence: 'Forget the note “Bike service” and every version of it',
  },
])('it names the note of $name only when the owner reads it', async (row) => {
  const ctx = setupTest();

  const card = await presentNotebookCall(row.operation, row.input, ctx.readNote);

  expect(card?.sentence).toBe(row.sentence);
});

test('it warns that a held forget changes nothing once the note moved past the version read', async () => {
  const ctx = setupTest();

  const card = await presentNotebookCall(
    'notebook.forget',
    { noteID: 'n-1', version: 1 },
    ctx.readNote,
  );

  expect(card).toStrictEqual({
    sentence:
      'Forget the note “Bike service”, which changed after it was read; approving changes nothing',
    fields: [
      { label: 'Read at version', value: '1' },
      { label: 'Now at version', value: '2' },
    ],
    approveLabel: 'Forget note',
    drawnFrom: 'active at version 2',
    canApprove: false,
  });
});

test.each([
  { name: 'an input the operation refuses', operation: 'notebook.write', input: { title: '' } },
  { name: 'an operation no card describes', operation: 'notebook.link', input: {} },
])('it gives no card for $name', async (row) => {
  const ctx = setupTest();

  const card = await presentNotebookCall(row.operation, row.input, ctx.readNote);

  expect(card).toBeNull();
});
