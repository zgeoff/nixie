import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it finds nothing for the owner in the text of a version written while the note was private', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Gift list',
    body: 'Telescope.',
    tags: ['gifts'],
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.edit', {
    noteID: written.noteID,
    title: 'Reading list',
    body: 'Two novels.',
    tags: ['books'],
    isPrivate: false,
  });

  const found = await ctx.asOwner('notebook.find', { text: 'telescope' });

  expect(found).toStrictEqual([]);
});

test('it finds for the owner across bounded pages exactly what one whole find returns', async () => {
  const ctx = await setupTest();

  await ctx.asAssistant('notebook.write', {
    title: 'Plum jam',
    body: '',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.write', {
    title: 'Fig jam',
    body: '',
    tags: [],
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.write', { title: 'Bread', body: '', tags: [], isPrivate: false });

  await ctx.asAssistant('notebook.write', {
    title: 'Quince',
    body: 'Like jam.',
    tags: [],
    isPrivate: false,
  });

  ctx.clock.advance(1000);

  await ctx.asAssistant('notebook.write', {
    title: 'Jam jars',
    body: '',
    tags: [],
    isPrivate: false,
  });

  const whole = await ctx.asOwner('notebook.find', { text: 'jam' });
  const page1 = await ctx.asOwner('notebook.find', { text: 'jam', limit: 2 });

  const [, last1] = page1;

  invariant(last1 !== undefined);

  const page2 = await ctx.asOwner('notebook.find', {
    text: 'jam',
    limit: 2,
    after: { editedAtMs: last1.editedAtMs, noteID: last1.noteID },
  });

  expect({ count: whole.length, pages: [...page1, ...page2] }).toStrictEqual({
    count: 3,
    pages: whole,
  });
});

test('it stops a find once its page is full, before opening an older note', async () => {
  const ctx = await setupTest();

  const older = await ctx.asAssistant('notebook.write', {
    title: 'Plum jam',
    body: '',
    tags: [],
    isPrivate: false,
  });

  ctx.clock.advance(1000);

  const newer = await ctx.asAssistant('notebook.write', {
    title: 'Fig jam',
    body: '',
    tags: [],
    isPrivate: false,
  });

  const history = await ctx.readHistory();

  const event = history.find(
    (found) => found.kind === 'notebook.note-written' && found.subjectID === older.noteID,
  );

  await ctx.damagePayload(event?.eventID ?? '');

  const result = await ctx.assistant().act('notebook.find', { text: 'jam', limit: 1 });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [{ type: 'notebook.note', id: newer.noteID }],
    value: [expect.objectContaining({ noteID: newer.noteID, title: 'Fig jam' })],
  });
});

test('it names only the notes it found as sources, not the notes it opened and passed over', async () => {
  const ctx = await setupTest();

  await ctx.asAssistant('notebook.write', { title: 'Bread', body: 'Rye.' });

  const jam = await ctx.asAssistant('notebook.write', { title: 'Plum jam', body: '' });
  const result = await ctx.assistant().act('notebook.find', { text: 'jam' });

  expect(result).toMatchObject({
    kind: 'done',
    sources: [{ type: 'notebook.note', id: jam.noteID }],
  });
});

test('it finds by text and tag whatever their case and surrounding spaces', async () => {
  const ctx = await setupTest();

  const rye = await ctx.asAssistant('notebook.write', {
    title: 'Rye loaf',
    body: '',
    tags: ['kitchen'],
  });

  const found = await ctx.asAssistant('notebook.find', { text: ' RYE ', tag: ' Kitchen' });

  expect(found.map((summary) => summary.noteID)).toStrictEqual([rye.noteID]);
});
