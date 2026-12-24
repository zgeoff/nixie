import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

test.each([
  [
    { noteID: 'n', version: 0 },
    {
      path: ['version'],
      message: 'set version to the version notebook_read returned',
      isOwnMessage: true,
      code: 'too_small',
      origin: 'number',
      minimum: 1,
      inclusive: true,
    },
  ],
  [
    { noteID: 'n', version: 1.5 },
    {
      path: ['version'],
      message: 'set version to the version notebook_read returned',
      isOwnMessage: true,
      code: 'invalid_type',
      expected: 'int',
    },
  ],
  [
    { noteID: 'n', version: 1, extra: true },
    {
      path: [],
      message: 'remove extra; send only noteID and version',
      isOwnMessage: true,
      code: 'unrecognized_keys',
    },
  ],
] as const)('it refuses the forget input %p', async (input, issue) => {
  const ctx = await setupTest();
  const result = await ctx.owner().actByName('notebook.forget', input);

  expect(result).toStrictEqual({ kind: 'invalid', issues: [issue] });
});

test('it says something that quotes a forgotten note may stay when a record of it is damaged', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Allotment plot',
    body: 'Two rows of beans.',
    tags: [],
    isPrivate: false,
  });

  const [event] = await ctx.readNotebookEvents();

  await ctx.damageClear(event?.eventID ?? 'missing');

  const forgotten = await ctx.asOwner('notebook.forget', { noteID: written.noteID, version: 1 });

  expect(forgotten).toStrictEqual({ kind: 'forgotten', mayLeaveQuotes: true });
});

test('it erases the content of every event about a forgotten note and keeps its version list', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Allotment plot',
    body: 'Plot SYNTH-4417 by the gate.',
    tags: ['garden'],
    isPrivate: false,
  });

  ctx.clock.advance(60_000);

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Plot SYNTH-4417, row two.' });

  ctx.clock.advance(60_000);

  await ctx.asOwner('notebook.forget', { noteID: written.noteID, version: 2 });

  const history = await ctx.readHistory();

  const noteEvents = history.filter(
    (event) => event.subjectID === written.noteID && event.kind.startsWith('notebook.'),
  );

  expect({
    erased: noteEvents.map((event) => event.isErased),
    read: await ctx.asAssistant('notebook.read', { noteID: written.noteID }),
    versions: await ctx.asAssistant('notebook.versions', { noteID: written.noteID }),
  }).toStrictEqual({
    erased: [true, true],
    read: {
      kind: 'found',
      note: {
        noteID: written.noteID,
        shortID: expect.any(String),
        state: 'forgotten',
        version: 2,
        createdAtMs: t0,
        editedAtMs: t0 + 60_000,
        forgottenAtMs: t0 + 120_000,
      },
    },
    versions: {
      kind: 'found',
      versions: [1, 2].map((version) => ({
        version,
        eventID: expect.any(String),
        atMs: t0 + (version - 1) * 60_000,
        actorID: ctx.actors.owner.id,
        isPrivate: false,
        title: null,
        body: null,
        tags: null,
      })),
    },
  });
});

test('it removes the links that point at a forgotten note', async () => {
  const ctx = await setupTest();

  const plan = await ctx.asOwner('notebook.write', {
    title: 'Trip plan',
    body: 'Train at nine.',
    tags: [],
    isPrivate: false,
  });

  const tickets = await ctx.asOwner('notebook.write', {
    title: 'Tickets',
    body: 'Booking SYNTH-77.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: plan.noteID,
    to: { kind: 'note', noteID: tickets.noteID },
    type: 'part-of',
    reason: 'booking SYNTH-77 covers the train',
  });

  await ctx.asOwner('notebook.forget', { noteID: tickets.noteID, version: 1 });

  const read = await ctx.asOwner('notebook.read', { noteID: plan.noteID });

  expect(read).toStrictEqual({
    kind: 'found',
    note: expect.objectContaining({ links: [], linkedFrom: [] }),
  });
});

test('it keeps the text of a note that linked to a forgotten note, and the links other notes made to it', async () => {
  const ctx = await setupTest();

  const plan = await ctx.asOwner('notebook.write', {
    title: 'Trip plan',
    body: 'Train at nine.',
    tags: [],
    isPrivate: false,
  });

  const tickets = await ctx.asOwner('notebook.write', {
    title: 'Tickets',
    body: 'Booking SYNTH-78.',
    tags: [],
    isPrivate: false,
  });

  const packing = await ctx.asOwner('notebook.write', {
    title: 'Packing',
    body: 'Raincoat and boots.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: packing.noteID,
    to: { kind: 'note', noteID: plan.noteID },
    type: 'related',
    reason: 'Pack for the train.',
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: plan.noteID,
    to: { kind: 'note', noteID: tickets.noteID },
    type: 'part-of',
    reason: 'booking SYNTH-78 covers the train',
  });

  await ctx.asOwner('notebook.forget', { noteID: tickets.noteID, version: 1 });

  const planRead = await ctx.asOwner('notebook.read', { noteID: plan.noteID });
  const packingRead = await ctx.asOwner('notebook.read', { noteID: packing.noteID });

  expect({ planRead, packingRead }).toStrictEqual({
    planRead: {
      kind: 'found',
      note: expect.objectContaining({
        body: 'Train at nine.',
        links: [],
        linkedFrom: [expect.objectContaining({ reason: 'Pack for the train.' })],
      }),
    },
    packingRead: {
      kind: 'found',
      note: expect.objectContaining({
        body: 'Raincoat and boots.',
        links: [expect.objectContaining({ reason: 'Pack for the train.' })],
      }),
    },
  });
});

test('it erases a link to an event of a note, and its reason, when that note is forgotten', async () => {
  const ctx = await setupTest();

  const cited = await ctx.asAssistant('notebook.write', {
    title: 'Quote',
    body: 'Roof repair.',
    tags: [],
    isPrivate: false,
  });

  const citing = await ctx.asAssistant('notebook.write', {
    title: 'Budget',
    body: 'House costs.',
    tags: [],
    isPrivate: false,
  });

  const history = await ctx.readHistory();

  const event = history.find(
    (found) => found.kind === 'notebook.note-written' && found.subjectID === cited.noteID,
  );

  await ctx.asAssistant('notebook.link', {
    fromNoteID: citing.noteID,
    to: { kind: 'event', eventID: event?.eventID ?? '' },
    type: 'cites',
    reason: 'Priced at SYNTH-QUOTE-5150.',
  });

  await ctx.asAssistant('notebook.forget', { noteID: cited.noteID, version: 1 });

  const read = await ctx.asAssistant('notebook.read', { noteID: citing.noteID });

  const text = ctx.readStoreText();

  expect({ read, hasReason: text.includes('SYNTH-QUOTE-5150') }).toMatchObject({
    read: { kind: 'found', note: { links: [] } },
    hasReason: false,
  });
});

test('it refuses a forget at a version the note moved past, and keeps the note readable', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Shed list',
    body: 'Rake and twine.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.edit', {
    noteID: written.noteID,
    body: 'Rake, twine and SYNTH-2210.',
  });

  const stale = await ctx.asOwnerRefused('notebook.forget', { noteID: written.noteID, version: 1 });
  const read = await ctx.asOwner('notebook.read', { noteID: written.noteID });
  const current = await ctx.asOwner('notebook.forget', { noteID: written.noteID, version: 2 });

  expect({ stale, read, current }).toStrictEqual({
    stale: { kind: 'stale', version: 2 },
    read: {
      kind: 'found',
      note: expect.objectContaining({ version: 2, body: 'Rake, twine and SYNTH-2210.' }),
    },
    current: { kind: 'forgotten' },
  });
});

test('it keeps no record that a forgotten note was private', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Bank question',
    body: 'Ask about the old account.',
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.forget', { noteID: written.noteID, version: 1 });

  const listed = await ctx.asAssistant('notebook.list', { include: 'all' });

  expect(listed).toStrictEqual([
    {
      noteID: written.noteID,
      shortID: expect.any(String),
      state: 'forgotten',
      version: 1,
      title: null,
      tags: [],
      isPrivate: false,
      editedAtMs: ctx.clock.now(),
    },
  ]);
});

test('it refuses a forget of a version that has moved on without asking the rules', async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Shed', body: 'Rake.' });

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Hoe.' });

  const before = ctx.readJudged().length;

  const refused = await ctx.asAssistantRefused('notebook.forget', {
    noteID: written.noteID,
    version: 1,
  });

  expect({ refused, judged: ctx.readJudged().length - before }).toStrictEqual({
    refused: { kind: 'stale', version: 2 },
    judged: 0,
  });
});

test('it refuses a second forget of a note', async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Shed', body: 'Rake.' });

  await ctx.asOwner('notebook.forget', { noteID: written.noteID, version: 1 });

  const refused = await ctx.asAssistantRefused('notebook.forget', {
    noteID: written.noteID,
    version: 1,
  });

  expect(refused).toStrictEqual({ kind: 'already-forgotten' });
});

test('it closes the card of a held forget once the note is forgotten another way', async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Shed', body: 'Rake.' });

  await ctx.holdForOwner('notebook.forget', { noteID: written.noteID, version: 1 });
  await ctx.asOwner('notebook.forget', { noteID: written.noteID, version: 1 });

  const cards = await ctx.countOpenCards();

  expect(cards).toBe(0);
});

test.each([
  ['edited', 'notebook.edit', { body: 'Hoe.' }],
  ['retired', 'notebook.retire', {}],
] as const)(
  'it closes the card of a held forget once the note is %s, and tells the assistant so',
  async (_how, name, change) => {
    const ctx = await setupTest();
    const written = await ctx.asOwner('notebook.write', { title: 'Shed', body: 'Rake.' });

    await ctx.holdForOwner('notebook.forget', { noteID: written.noteID, version: 1 });
    await ctx.asOwner(name, { noteID: written.noteID, ...change });

    const cards = await ctx.countOpenCards();
    const heard = await ctx.readLateResults();

    expect({ cards, heard }).toStrictEqual({
      cards: 0,
      heard: [
        {
          kind: 'withdrawn',
          actionID: expect.any(String),
          by: { kind: 'changed', subject: { type: 'notebook.note', id: written.noteID } },
        },
      ],
    });
  },
);

test('it offers a forget to the rules as a change that cannot be undone', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Shop',
    body: 'Oats.',
    tags: [],
  });

  await ctx.asAssistant('notebook.forget', { noteID: written.noteID, version: 1 });

  const judged = ctx.readJudged().filter((call) => call.operation === 'notebook.forget');

  expect(judged).toContainEqual({ operation: 'notebook.forget', undoable: false });
});
