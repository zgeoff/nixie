import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it names the written note as the source of a private write, and marks the write private', async () => {
  const ctx = await setupTest();

  const result = await ctx.assistant().act('notebook.write', {
    title: 'Diary',
    body: 'The spare key is under the pot.',
    isPrivate: true,
  });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'written', noteID: expect.any(String), version: 1 },
    sources: [{ type: 'notebook.note', id: expect.any(String) }],
    isPrivate: true,
  });
});

test('it leaves a public write unmarked', async () => {
  const ctx = await setupTest();
  const result = await ctx.assistant().act('notebook.write', { title: 'Shop', body: 'Oats.' });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'written', noteID: expect.any(String), version: 1 },
    sources: [{ type: 'notebook.note', id: expect.any(String) }],
    changed: expect.any(String),
  });
});

test('it offers a note write to the rules as a change that can be undone, since retire and forget take it back', async () => {
  const ctx = await setupTest();

  await ctx.asAssistant('notebook.write', { title: 'Shop', body: 'Oats.', tags: [] });

  const judged = ctx.readJudged().filter((call) => call.operation === 'notebook.write');

  expect(judged).toContainEqual({ operation: 'notebook.write', undoable: true });
});

test("it answers not found to the owner's read, retire and forget of a private note the assistant wrote, and keeps it for the assistant", async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Surprise party',
    body: 'Saturday at the boathouse.',
    isPrivate: true,
  });

  const owner = {
    read: await ctx.asOwner('notebook.read', { noteID: written.noteID }),
    retire: await ctx.asOwnerRefused('notebook.retire', { noteID: written.noteID }),
    forget: await ctx.asOwnerRefused('notebook.forget', { noteID: written.noteID, version: 1 }),
  };

  const assistantRead = await ctx.asAssistant('notebook.read', { noteID: written.noteID });

  expect({ owner, assistantRead }).toStrictEqual({
    owner: {
      read: { kind: 'not-found' },
      retire: { kind: 'not-found' },
      forget: { kind: 'not-found' },
    },
    assistantRead: {
      kind: 'found',
      note: expect.objectContaining({ body: 'Saturday at the boathouse.', isPrivate: true }),
    },
  });
});
