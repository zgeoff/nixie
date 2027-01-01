import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

async function setupTest() {
  const ctx = await startNotebookTestHost();
  const note = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'Sow beans.' });

  return { ...ctx, noteID: note.noteID };
}

test('it lists the edit tool wording for keeping your own notes', async () => {
  const ctx = await setupTest();

  const edit = ctx.assistant().findListing('notebook.edit');
  const privateDescription = expect.stringContaining('sees in a section below the other notes');
  const privateField = expect.objectContaining({ description: privateDescription });

  expect(edit?.input).toStrictEqual(
    expect.objectContaining({
      properties: expect.objectContaining({ isPrivate: privateField }),
    }),
  );
});

test('it makes a version for each edit and keeps the old ones readable', async () => {
  const ctx = await setupTest();

  const noteID = ctx.noteID;

  const edited = await ctx.asAssistant('notebook.edit', {
    noteID,
    version: 1,
    changes: [{ find: 'beans', replace: 'peas' }],
  });

  const old = await ctx.asAssistant('notebook.read', { noteID, version: 1 });
  const now = await ctx.asAssistant('notebook.read', { noteID });

  const readOld =
    old.kind === 'note'
      ? { version: old.version, versionCount: old.versionCount, body: old.body }
      : null;

  const readNow = now.kind === 'note' ? { version: now.version, body: now.body } : null;

  expect({
    edited,
    old: readOld,
    now: readNow,
  }).toStrictEqual({
    edited: { version: 2 },
    old: { version: 1, versionCount: 2, body: 'Sow beans.' },
    now: { version: 2, body: 'Sow peas.' },
  });
});

test('it edits a retired note and leaves it retired', async () => {
  const ctx = await setupTest();

  const noteID = ctx.noteID;

  await ctx.asAssistant('notebook.retire', { noteID });
  await ctx.asAssistant('notebook.edit', { noteID, append: ' Water.' });

  const read = await ctx.asAssistant('notebook.read', { noteID });

  const shown = read.kind === 'note' ? { body: read.body, isRetired: read.isRetired } : null;

  expect(shown).toStrictEqual({
    body: 'Sow beans. Water.',
    isRetired: true,
  });
});

test('it refuses 51 changes before it looks at the note', async () => {
  const ctx = await setupTest();

  const change = { find: 'a', replace: 'b' };

  const result = await ctx.assistant().act('notebook.edit', {
    noteID: ctx.noteID,
    version: 1,
    changes: Array.from({ length: 51 }, () => change),
  });

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [expect.objectContaining({ path: ['changes'] })],
  });
});

test.each([
  ['adds the text of a waiting addition', { append: ' Water.' }, 'done', ' Done. Water.'],
  ['refuses a waiting edit as stale', { version: 1, body: 'Rest.' }, 'refused', ' Done.'],
] as const)(
  'it %s when you say yes after the note changed',
  async (_what, waiting, kind, ending) => {
    const ctx = await setupTest();

    const noteID = ctx.noteID;

    ctx.hold('notebook.edit');

    await ctx.assistant().act('notebook.edit', { noteID, ...waiting });
    await ctx.asAssistant('notebook.retire', { noteID });
    await ctx.asAssistant('notebook.restore', { noteID });

    ctx.release('notebook.edit');

    await ctx.asAssistant('notebook.edit', { noteID, append: ' Done.' });

    const answered = await ctx.approve();
    const read = await ctx.asAssistant('notebook.read', { noteID });

    expect({
      answered,
      body: read.kind === 'note' ? read.body : null,
    }).toStrictEqual({
      answered: expect.objectContaining({
        kind: 'done',
        value: { kind: 'answered', result: expect.objectContaining({ kind }) },
      }),
      body: `Sow beans.${ending}`,
    });
  },
);

test('it shows each passage beside its replacement on the card', async () => {
  const ctx = await setupTest();

  ctx.hold('notebook.edit');

  await ctx.assistant().act('notebook.edit', {
    noteID: ctx.noteID,
    version: 1,
    changes: [
      { find: 'Sow', replace: 'Plant' },
      { find: 'beans', replace: 'peas', all: true },
    ],
    append: ' Water.',
    tags: [],
    retireOn: '2031-07-01',
    isPrivate: false,
    title: 'Rows',
  });

  const [question] = await ctx.readOpenQuestions();

  invariant(question?.description.kind === 'drawn', 'the edit waits on a card');

  expect(
    question.description.value.fields.map((field) => [
      field.label,
      'value' in field && field.value,
    ]),
  ).toStrictEqual([
    ['Note', 'Beds'],
    ['New title', 'Rows'],
    ['Replace 1', 'Sow'],
    ['With 1', 'Plant'],
    ['Replace each 2', 'beans'],
    ['With 2', 'peas'],
    ['Add at the end', ' Water.'],
    ['Tags', 'none'],
    ['Retires', '1 July 2031 at 00:00'],
    ['One of your own notes from now on', 'no'],
  ]);
});
