import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it keeps a retired note readable, out of the default list, and closed to edits', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Old router password',
    body: 'Replaced in March.',
    tags: [],
    isPrivate: false,
  });

  ctx.clock.advance(1000);

  await ctx.asOwner('notebook.retire', { noteID: written.noteID });

  const after = {
    current: await ctx.asOwner('notebook.list', {}),
    all: await ctx.asOwner('notebook.list', { include: 'all' }),
    edit: await ctx.asOwnerRefused('notebook.edit', { noteID: written.noteID, body: 'New text.' }),
    read: await ctx.asOwner('notebook.read', { noteID: written.noteID }),
  };

  expect(after).toStrictEqual({
    current: [],
    all: [expect.objectContaining({ noteID: written.noteID, state: 'retired' })],
    edit: { kind: 'retired', noteID: written.noteID },
    read: {
      kind: 'found',
      note: expect.objectContaining({
        state: 'retired',
        body: 'Replaced in March.',
        retiredAtMs: ctx.clock.now(),
      }),
    },
  });
});

test('it names the retired note as the source of a retire', async () => {
  const ctx = await setupTest();
  const written = await ctx.asAssistant('notebook.write', { title: 'Shed', body: 'Rake.' });
  const result = await ctx.assistant().act('notebook.retire', { noteID: written.noteID });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'retired' },
    sources: [{ type: 'notebook.note', id: written.noteID }],
    changed: expect.any(String),
  });
});

test('it closes the card of a held retire once the note changed', async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Shed', body: 'Rake.' });

  await ctx.holdForOwner('notebook.retire', { noteID: written.noteID });
  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Hoe.' });

  const cards = await ctx.countOpenCards();

  expect(cards).toBe(0);
});

test('it refuses a retire of a retired note without asking the rules', async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Shed', body: 'Rake.' });

  await ctx.asOwner('notebook.retire', { noteID: written.noteID });

  const before = ctx.readJudged().length;

  const refused = await ctx.asAssistantRefused('notebook.retire', { noteID: written.noteID });

  expect({ refused, judged: ctx.readJudged().length - before }).toStrictEqual({
    refused: { kind: 'already-retired' },
    judged: 0,
  });
});

test('it asks nobody about a retire of a note whose words cannot be opened', async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Shed', body: 'Rake.' });
  const events = await ctx.readNotebookEvents();

  const eventID = events[0]?.eventID ?? 'missing';

  await ctx.damagePayload(eventID);

  const before = ctx.readJudged().length;

  const result = await ctx.assistant().act('notebook.retire', { noteID: written.noteID });

  expect({ result, judged: ctx.readJudged().length - before }).toStrictEqual({
    result: {
      kind: 'failed',
      isPrivate: true,
      actionID: expect.any(String),
      reason: expect.stringContaining(`notebook event ${eventID} is damaged`),
    },
    judged: 0,
  });
});

test('it offers a retire to the rules as a change that cannot be undone', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Shop',
    body: 'Oats.',
    tags: [],
  });

  await ctx.asAssistant('notebook.retire', { noteID: written.noteID });

  const judged = ctx.readJudged().filter((call) => call.operation === 'notebook.retire');

  expect(judged).toContainEqual({ operation: 'notebook.retire', undoable: false });
});
