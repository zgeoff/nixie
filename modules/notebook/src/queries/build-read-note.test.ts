import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test('it reads a note with its current content, links and the links that point at it', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const hinge = await ctx.asOwner('notebook.write', {
    title: 'Gate hinge',
    body: 'Needs oil.',
    tags: [],
    isPrivate: false,
  });

  const fence = await ctx.asOwner('notebook.write', {
    title: 'Fence repair',
    body: 'Two panels.',
    tags: ['yard'],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: fence.noteID,
    to: { kind: 'note', noteID: hinge.noteID },
    type: 'related',
    reason: 'same weekend',
  });

  const read = await ctx.asAssistant('notebook.read', { noteID: hinge.noteID });

  expect(read).toStrictEqual({
    kind: 'found',
    note: {
      noteID: hinge.noteID,
      shortID: expect.any(String),
      state: 'active',
      version: 1,
      title: 'Gate hinge',
      body: 'Needs oil.',
      tags: [],
      isPrivate: false,
      createdAtMs: t0,
      editedAtMs: t0,
      retiredAtMs: null,
      links: [],
      linkedFrom: [
        {
          linkID: expect.any(String),
          fromNoteID: fence.noteID,
          to: { kind: 'note', noteID: hinge.noteID },
          toNoteID: hinge.noteID,
          type: 'related',
          reason: 'same weekend',
          atMs: t0,
        },
      ],
    },
  });
});

test('it hides a private note from the owner on read, and shows it to the assistant', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Safe code',
    body: 'Left, right, left.',
    tags: [],
    isPrivate: true,
  });

  const reads = {
    owner: await ctx.asOwner('notebook.read', { noteID: written.noteID }),
    assistant: await ctx.asAssistant('notebook.read', { noteID: written.noteID }),
  };

  expect(reads).toStrictEqual({
    owner: { kind: 'not-found' },
    assistant: {
      kind: 'found',
      note: expect.objectContaining({ title: 'Safe code', isPrivate: true }),
    },
  });
});

test('it hides from the owner a link between an open note and a private one, both ways', async () => {
  const ctx = await setupTest();

  const open = await ctx.asAssistant('notebook.write', {
    title: 'Shed key',
    body: 'Spare one somewhere.',
    tags: [],
    isPrivate: false,
  });

  const secret = await ctx.asAssistant('notebook.write', {
    title: 'Hiding place',
    body: 'Under the third stone.',
    tags: [],
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: open.noteID,
    to: { kind: 'note', noteID: secret.noteID },
    type: 'related',
    reason: 'the spare is under the third stone',
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: secret.noteID,
    to: { kind: 'note', noteID: open.noteID },
    type: 'cites',
  });

  const read = await ctx.asOwner('notebook.read', { noteID: open.noteID });

  expect(read).toStrictEqual({
    kind: 'found',
    note: expect.objectContaining({ links: [], linkedFrom: [] }),
  });
});

test('it fails a read of a note whose text is damaged, naming the event', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Seed order',
    body: 'Broad beans.',
    tags: [],
    isPrivate: false,
  });

  const history = await ctx.readHistory();

  const event = history.find((found) => found.kind === 'notebook.note-written');

  expect(event).toBeDefined();

  await ctx.damagePayload(event?.eventID ?? '');

  const result = await ctx.assistant().act('notebook.read', { noteID: written.noteID });

  expect(result).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: expect.stringContaining(event?.eventID ?? 'the written event'),
  });
});

test('it hides from the owner a link from an open note to an event of a private note', async () => {
  const ctx = await setupTest();

  const hidden = await ctx.asAssistant('notebook.write', {
    title: 'Surprise',
    body: 'Party on Friday.',
    tags: [],
    isPrivate: true,
  });

  const open = await ctx.asAssistant('notebook.write', {
    title: 'Week plan',
    body: 'Errands.',
    tags: [],
    isPrivate: false,
  });

  const history = await ctx.readHistory();

  const cited = history.find(
    (found) => found.kind === 'notebook.note-written' && found.subjectID === hidden.noteID,
  );

  await ctx.asAssistant('notebook.link', {
    fromNoteID: open.noteID,
    to: { kind: 'event', eventID: cited?.eventID ?? '' },
    type: 'cites',
    reason: 'Plan around the party.',
  });

  const read = await ctx.asOwner('notebook.read', { noteID: open.noteID });

  expect(read).toMatchObject({ kind: 'found', note: { links: [], linkedFrom: [] } });
});

test('it hides from the owner a link to a version written while its note was private', async () => {
  const ctx = await setupTest();

  const draft = await ctx.asAssistant('notebook.write', {
    title: 'Gift ideas',
    body: 'A kite for the birthday.',
    tags: [],
    isPrivate: true,
  });

  const history = await ctx.readHistory();

  const cited = history.find(
    (found) => found.kind === 'notebook.note-written' && found.subjectID === draft.noteID,
  );

  await ctx.asAssistant('notebook.edit', {
    noteID: draft.noteID,
    body: 'Ask about the weekend.',
    isPrivate: false,
  });

  const open = await ctx.asAssistant('notebook.write', {
    title: 'Week plan',
    body: 'Errands.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: open.noteID,
    to: { kind: 'event', eventID: cited?.eventID ?? '' },
    type: 'cites',
    reason: 'The kite plan.',
  });

  const read = await ctx.asOwner('notebook.read', { noteID: open.noteID });

  expect(read).toMatchObject({ kind: 'found', note: { links: [], linkedFrom: [] } });
});

test('it names the read note and the note that links to it as sources, and marks the read private', async () => {
  const ctx = await setupTest();
  const read = await ctx.asAssistant('notebook.write', { title: 'Boiler', body: 'Serviced.' });
  const citing = await ctx.asAssistant('notebook.write', { title: 'House', body: 'Costs.' });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: citing.noteID,
    to: { kind: 'note', noteID: read.noteID },
    type: 'related',
  });

  const result = await ctx.assistant().act('notebook.read', { noteID: read.noteID });

  expect(result).toMatchObject({
    kind: 'done',
    sources: [
      { type: 'notebook.note', id: read.noteID },
      { type: 'notebook.note', id: citing.noteID },
    ],
    isPrivate: true,
  });
});

test('it names only the read note as the source of a read of a public note with no links', async () => {
  const ctx = await setupTest();
  const written = await ctx.asAssistant('notebook.write', { title: 'Boiler', body: 'Serviced.' });
  const result = await ctx.assistant().act('notebook.read', { noteID: written.noteID });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: expect.objectContaining({ kind: 'found' }),
    sources: [{ type: 'notebook.note', id: written.noteID }],
  });
});

test('it names the note a read note links to as a source of the read', async () => {
  const ctx = await setupTest();
  const read = await ctx.asAssistant('notebook.write', { title: 'Boiler', body: 'Serviced.' });
  const linked = await ctx.asAssistant('notebook.write', { title: 'Quote', body: 'Parts.' });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: read.noteID,
    to: { kind: 'note', noteID: linked.noteID },
    type: 'related',
  });

  const result = await ctx.assistant().act('notebook.read', { noteID: read.noteID });

  expect(result).toMatchObject({
    sources: [
      { type: 'notebook.note', id: read.noteID },
      { type: 'notebook.note', id: linked.noteID },
    ],
  });
});

test('it finds a note by an ID sent with spaces around it', async () => {
  const ctx = await setupTest();
  const written = await ctx.asAssistant('notebook.write', { title: 'Shed', body: 'Rake.' });

  const read = await ctx.assistant().actUnchecked('notebook.read', {
    noteID: ` ${written.noteID} `,
  });

  expect(read).toMatchObject({ kind: 'done', value: { kind: 'found', note: { title: 'Shed' } } });
});
