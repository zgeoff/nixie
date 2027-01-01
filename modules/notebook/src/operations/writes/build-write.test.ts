import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

test('it lists the note tool wording for finding notes again and keeping your own notes', async () => {
  const ctx = await startNotebookTestHost();

  const assistant = ctx.assistant();
  const write = assistant.findListing('notebook.write');
  const edit = assistant.findListing('notebook.edit');
  const privateDescription = expect.stringContaining('sees in a section below the other notes');
  const privateField = expect.objectContaining({ description: privateDescription });

  const privateInput = expect.objectContaining({
    properties: expect.objectContaining({ isPrivate: privateField }),
  });

  expect({
    writeDescription: write?.description,
    writeInput: write?.input,
    editInput: edit?.input,
  }).toStrictEqual({
    writeDescription: expect.stringContaining(
      'You see a note only when you open it with notebook_read or find it with notebook_find, so give it a descriptive title and tags',
    ),
    writeInput: privateInput,
    editInput: privateInput,
  });
});

test('it writes a note with every field, and gives its ID and version', async () => {
  const ctx = await startNotebookTestHost();

  const retireAt = ctx.clock.now() + 60_000;

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Beds',
    body: 'Sow beans.',
    tags: ['garden', 'Garden'],
    isPrivate: true,
    retireAt,
  });

  expect({
    written,
    read: await ctx.asAssistant('notebook.read', { noteID: written.noteID }),
  }).toStrictEqual({
    written: { noteID: expect.any(String), shortID: expect.stringMatching(/^nte_/u), version: 1 },
    read: {
      agentID: 'assistant',
      isSystem: false,
      kind: 'note',
      noteID: written.noteID,
      shortID: written.shortID,
      version: 1,
      newestVersion: 1,
      versionCount: 1,
      versionAtMs: ctx.clock.now(),
      title: 'Beds',
      tags: ['garden'],
      isPrivate: true,
      isRetired: false,
      isChecklist: false,
      checkedCount: 0,
      body: 'Sow beans.',
      part: 1,
      parts: 1,
      links: [],
      linkCount: 0,
      linkedFrom: [],
      linkedFromCount: 0,
      retireAtMs: retireAt,
      retiredAtMs: null,
      readAtMs: null,
    },
  });
});

test.each([
  ['neither a text nor a checklist', { title: 'Beds' }, ['body']],
  ['a text and a checklist', { title: 'Beds', body: 'x', checklist: [] }, ['body']],
  ['2 dates', { title: 'Beds', body: 'x', retireAt: 5, retireOn: '2031-07-01' }, ['retireOn']],
  ['a title on 2 lines', { title: 'Beds\nRows', body: 'x' }, ['title']],
  ['a title of 201 characters', { title: 'x'.repeat(201), body: 'x' }, ['title']],
  [
    '11 tags',
    { title: 'Beds', body: 'x', tags: Array.from({ length: 11 }, (_, index) => String(index)) },
    ['tags'],
  ],
] as const)('it calls %s an error', async (_what, input, path) => {
  const ctx = await startNotebookTestHost();
  const result = await ctx.assistant().actByName('notebook.write', input);

  expect(result).toStrictEqual({
    kind: 'invalid',
    issues: [expect.objectContaining({ path })],
  });
});

test('it refuses a note longer than the character limit', async () => {
  const ctx = await startNotebookTestHost({ noteChars: 5 });
  const result = await ctx.asAssistantRefused('notebook.write', { title: 'Rows', body: '123456' });

  expect(result).toStrictEqual({ kind: 'too-long', maxChars: 5 });
});

test('it shows the words of a new note on the card, each to edit, and writes what the user changed', async () => {
  const ctx = await startNotebookTestHost();

  ctx.hold('notebook.write');

  await ctx.assistant().act('notebook.write', { title: 'Beds', body: 'Sow.', tags: ['garden'] });

  const [question] = await ctx.readOpenQuestions();

  const card = question?.description.kind === 'drawn' ? question.description.value : null;

  expect({
    sentence: card?.sentence,
    fields: card?.fields,
    approveLabel: card?.approveLabel,
  }).toStrictEqual({
    sentence: 'Write a note',
    fields: [
      { label: 'Title', value: 'Beds', edit: { path: ['title'], kind: 'text' } },
      { label: 'Text', value: 'Sow.', edit: { path: ['body'], kind: 'text' } },
      { label: 'Tag 1', value: 'garden', edit: { path: ['tags', 0], kind: 'text' } },
    ],
    approveLabel: 'Write note',
  });
});
