import { expect, onTestFinished, test } from 'bun:test';
import { manualClock } from '@heynixie/core/test-utils';
import { startNotebook } from './start-notebook.ts';

async function setupTest() {
  const clock = manualClock(Date.parse('2031-05-02T08:00:00.000Z'));

  const testbed = await startNotebook({ clock });

  onTestFinished(() => testbed.stop());

  return { clock, ...testbed };
}

test('it keeps every version of an edited note, oldest first, each with its whole content', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Pond liner',
    body: 'Measure twice.',
    tags: ['pond'],
    isPrivate: false,
  });

  ctx.clock.advance(60_000);

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Four by three metres.' });

  ctx.clock.advance(60_000);

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, tags: ['pond', 'summer'] });

  const versions = await ctx.asOwner('notebook.versions', { noteID: written.noteID });

  expect(versions).toStrictEqual({
    kind: 'found',
    versions: [
      {
        version: 1,
        eventID: expect.any(String),
        atMs: t0,
        actorID: ctx.actors.owner.actorID,
        isPrivate: false,
        title: 'Pond liner',
        body: 'Measure twice.',
        tags: ['pond'],
      },
      {
        version: 2,
        eventID: expect.any(String),
        atMs: t0 + 60_000,
        actorID: ctx.actors.owner.actorID,
        isPrivate: false,
        title: 'Pond liner',
        body: 'Four by three metres.',
        tags: ['pond'],
      },
      {
        version: 3,
        eventID: expect.any(String),
        atMs: t0 + 120_000,
        actorID: ctx.actors.assistant.actorID,
        isPrivate: false,
        title: 'Pond liner',
        body: 'Four by three metres.',
        tags: ['pond', 'summer'],
      },
    ],
  });
});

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
      shortID: null,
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

test('it makes no version for an edit that changes nothing', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Seed order',
    body: 'Beans.',
    tags: ['seeds'],
    isPrivate: false,
  });

  const edited = await ctx.asOwner('notebook.edit', {
    noteID: written.noteID,
    body: 'Beans.',
    tags: ['Seeds'],
  });

  expect(edited).toStrictEqual({ kind: 'unchanged', noteID: written.noteID, version: 1 });
});

test('it refuses an edit made from an older version and names the current one', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Fence posts',
    body: 'Twelve posts.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, version: 1, body: 'Ten.' });

  const stale = await ctx.asOwner('notebook.edit', {
    noteID: written.noteID,
    version: 1,
    body: 'Fourteen.',
  });

  expect(stale).toStrictEqual({ kind: 'stale', noteID: written.noteID, version: 2 });
});

test('it makes no version for a stale edit', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Fence posts',
    body: 'Twelve posts.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, version: 1, body: 'Ten.' });
  await ctx.asOwner('notebook.edit', { noteID: written.noteID, version: 1, body: 'Fourteen.' });

  const versions = await ctx.asOwner('notebook.versions', { noteID: written.noteID });

  expect(versions).toStrictEqual({
    kind: 'found',
    versions: [
      {
        version: 1,
        eventID: expect.any(String),
        atMs: t0,
        actorID: ctx.actors.owner.actorID,
        isPrivate: false,
        title: 'Fence posts',
        body: 'Twelve posts.',
        tags: [],
      },
      {
        version: 2,
        eventID: expect.any(String),
        atMs: t0,
        actorID: ctx.actors.assistant.actorID,
        isPrivate: false,
        title: 'Fence posts',
        body: 'Ten.',
        tags: [],
      },
    ],
  });
});

test('it applies an edit made from the current version', async () => {
  const ctx = await setupTest();

  const written = await ctx.asOwner('notebook.write', {
    title: 'Fence posts',
    body: 'Twelve posts.',
    tags: [],
    isPrivate: false,
  });

  const edited = await ctx.asOwner('notebook.edit', {
    noteID: written.noteID,
    version: 1,
    body: 'Ten.',
  });

  expect(edited).toStrictEqual({ kind: 'edited', noteID: written.noteID, version: 2 });
});

test('it refuses a part-of link that would make a note part of itself through a chain', async () => {
  const ctx = await setupTest();

  const shed = await ctx.asOwner('notebook.write', {
    title: 'Shed',
    body: 'Back of the garden.',
    tags: [],
    isPrivate: false,
  });

  const shelf = await ctx.asOwner('notebook.write', {
    title: 'Shelf',
    body: 'Left wall.',
    tags: [],
    isPrivate: false,
  });

  const box = await ctx.asOwner('notebook.write', {
    title: 'Seed box',
    body: 'Tin with a red lid.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: box.noteID,
    to: { kind: 'note', noteID: shelf.noteID },
    type: 'part-of',
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: shelf.noteID,
    to: { kind: 'note', noteID: shed.noteID },
    type: 'part-of',
  });

  const linked = await ctx.asOwner('notebook.link', {
    fromNoteID: shed.noteID,
    to: { kind: 'note', noteID: box.noteID },
    type: 'part-of',
  });

  expect(linked).toStrictEqual({ kind: 'cycle', noteIDs: [shed.noteID, box.noteID] });
});

test('it refuses a part-of link back to a note that is already part of the other', async () => {
  const ctx = await setupTest();

  const shelf = await ctx.asOwner('notebook.write', {
    title: 'Shelf',
    body: 'Left wall.',
    tags: [],
    isPrivate: false,
  });

  const box = await ctx.asOwner('notebook.write', {
    title: 'Seed box',
    body: 'Tin with a red lid.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: box.noteID,
    to: { kind: 'note', noteID: shelf.noteID },
    type: 'part-of',
  });

  const linked = await ctx.asOwner('notebook.link', {
    fromNoteID: shelf.noteID,
    to: { kind: 'note', noteID: box.noteID },
    type: 'part-of',
  });

  expect(linked).toStrictEqual({ kind: 'cycle', noteIDs: [shelf.noteID, box.noteID] });
});

test('it allows a related link that runs against a part-of link', async () => {
  const ctx = await setupTest();

  const shelf = await ctx.asOwner('notebook.write', {
    title: 'Shelf',
    body: 'Left wall.',
    tags: [],
    isPrivate: false,
  });

  const box = await ctx.asOwner('notebook.write', {
    title: 'Seed box',
    body: 'Tin with a red lid.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asOwner('notebook.link', {
    fromNoteID: box.noteID,
    to: { kind: 'note', noteID: shelf.noteID },
    type: 'part-of',
  });

  const linked = await ctx.asOwner('notebook.link', {
    fromNoteID: shelf.noteID,
    to: { kind: 'note', noteID: box.noteID },
    type: 'related',
  });

  expect(linked).toStrictEqual({
    kind: 'linked',
    linkID: expect.any(String),
    noteIDs: [shelf.noteID, box.noteID],
  });
});

test('it shows the owner only the number, time and author of versions written while a now-public note was private', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Gift list',
    body: 'Telescope.',
    tags: ['gifts'],
    isPrivate: true,
  });

  ctx.clock.advance(60_000);

  await ctx.asAssistant('notebook.edit', {
    noteID: written.noteID,
    title: 'Reading list',
    body: 'Two novels.',
    tags: ['books'],
    isPrivate: false,
  });

  const versions = await ctx.asOwner('notebook.versions', { noteID: written.noteID });

  expect(versions).toStrictEqual({
    kind: 'found',
    versions: [
      { version: 1, atMs: t0, actorID: ctx.actors.assistant.actorID },
      {
        version: 2,
        eventID: expect.any(String),
        atMs: t0 + 60_000,
        actorID: ctx.actors.assistant.actorID,
        isPrivate: false,
        title: 'Reading list',
        body: 'Two novels.',
        tags: ['books'],
      },
    ],
  });
});

test('it shows the assistant the content of versions written while a now-public note was private', async () => {
  const ctx = await setupTest();

  const t0 = ctx.clock.now();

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

  const versions = await ctx.asAssistant('notebook.versions', { noteID: written.noteID });

  expect(versions).toStrictEqual({
    kind: 'found',
    versions: [
      {
        version: 1,
        eventID: expect.any(String),
        atMs: t0,
        actorID: ctx.actors.assistant.actorID,
        isPrivate: true,
        title: 'Gift list',
        body: 'Telescope.',
        tags: ['gifts'],
      },
      {
        version: 2,
        eventID: expect.any(String),
        atMs: t0,
        actorID: ctx.actors.assistant.actorID,
        isPrivate: false,
        title: 'Reading list',
        body: 'Two novels.',
        tags: ['books'],
      },
    ],
  });
});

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

test('it leaves private notes out of what the owner lists and finds', async () => {
  const ctx = await setupTest();

  const open = await ctx.asAssistant('notebook.write', {
    title: 'Paint colours',
    body: 'Sage for the hall.',
    tags: ['house'],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.write', {
    title: 'Gift ideas',
    body: 'A sage plant for the hall.',
    tags: ['house'],
    isPrivate: true,
  });

  const seen = {
    list: await ctx.asOwner('notebook.list', { include: 'all' }),
    find: await ctx.asOwner('notebook.find', { text: 'SAGE', include: 'all' }),
    tag: await ctx.asOwner('notebook.find', { tag: 'house' }),
  };

  const onlyOpen = [expect.objectContaining({ noteID: open.noteID })];

  expect(seen).toStrictEqual({ list: onlyOpen, find: onlyOpen, tag: onlyOpen });
});

test('it hides every version of a note from the owner once an edit makes it private', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Ladder',
    body: 'Borrowed from next door.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, isPrivate: true });

  const versions = await ctx.asOwner('notebook.versions', { noteID: written.noteID });

  expect(versions).toStrictEqual({ kind: 'not-found' });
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

test.each([
  ['notebook.edit', { body: 'Changed.' }],
  ['notebook.retire', {}],
  ['notebook.forget', { version: 1 }],
  ['notebook.versions', {}],
] as const)(
  'it answers %s on a private note to the owner as not found, and changes nothing',
  async (name, extra) => {
    const ctx = await setupTest();

    const written = await ctx.asAssistant('notebook.write', {
      title: 'Bank question',
      body: 'Ask about the old account.',
      tags: [],
      isPrivate: true,
    });

    const before = ctx.readHistory().length;

    const result = await ctx.owner().call(name, { noteID: written.noteID, ...extra });

    expect({ result, appended: ctx.readHistory().length - before }).toStrictEqual({
      result: { kind: 'done', value: { kind: 'not-found' } },
      appended: 0,
    });
  },
);

test('it refuses the owner a link to a private note as if the note did not exist', async () => {
  const ctx = await setupTest();

  const open = await ctx.asAssistant('notebook.write', {
    title: 'Holiday',
    body: 'Coast in June.',
    tags: [],
    isPrivate: false,
  });

  const secret = await ctx.asAssistant('notebook.write', {
    title: 'Surprise',
    body: 'Book the cabin.',
    tags: [],
    isPrivate: true,
  });

  const linked = await ctx.asOwner('notebook.link', {
    fromNoteID: open.noteID,
    to: { kind: 'note', noteID: secret.noteID },
    type: 'related',
  });

  expect(linked).toStrictEqual({ kind: 'not-found', which: 'to', noteIDs: [open.noteID] });
});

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
    edit: await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'New text.' }),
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

  const noteEvents = ctx
    .readHistory()
    .filter((event) => event.subject.id === written.noteID && event.kind.startsWith('notebook.'));

  expect({
    payloads: noteEvents.map((event) => event.payload.kind),
    read: await ctx.asAssistant('notebook.read', { noteID: written.noteID }),
    versions: await ctx.asAssistant('notebook.versions', { noteID: written.noteID }),
  }).toStrictEqual({
    payloads: ['erased', 'erased'],
    read: {
      kind: 'found',
      note: {
        noteID: written.noteID,
        shortID: null,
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
        actorID: ctx.actors.owner.actorID,
        isPrivate: false,
        title: null,
        body: null,
        tags: null,
      })),
    },
  });
});

test('it leaves no copy of a forgotten note text in the store files', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Locker',
    body: 'Combination SYNTH-9031-ZQ.',
    tags: [],
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.forget', { noteID: written.noteID, version: 1 });

  const text = await ctx.readStoreText();

  expect(text).not.toContain('SYNTH-9031-ZQ');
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

test('it hides forgotten notes from the owner, even in a list of all notes', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Draft letter',
    body: 'Dear council.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.forget', { noteID: written.noteID, version: 1 });

  const seen = {
    owner: await ctx.asOwner('notebook.list', { include: 'all' }),
    assistant: await ctx.asAssistant('notebook.list', { include: 'all' }),
  };

  expect(seen).toStrictEqual({
    owner: [],
    assistant: [
      expect.objectContaining({ noteID: written.noteID, state: 'forgotten', title: null }),
    ],
  });
});

test('it rebuilds the same notes, versions and links from the log', async () => {
  const ctx = await setupTest();

  const kept = await ctx.asAssistant('notebook.write', {
    title: 'Boiler service',
    body: 'Due in October.',
    tags: ['house'],
    isPrivate: false,
  });

  const gone = await ctx.asAssistant('notebook.write', {
    title: 'Old quote',
    body: 'From the first plumber.',
    tags: [],
    isPrivate: true,
  });

  ctx.clock.advance(1000);

  await ctx.asAssistant('notebook.edit', { noteID: kept.noteID, isPrivate: true });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: kept.noteID,
    to: { kind: 'event', eventID: 'b5f3c1de-0000-4000-8000-000000000001' },
    type: 'cites',
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: kept.noteID,
    to: { kind: 'note', noteID: gone.noteID },
    type: 'supersedes',
  });

  await ctx.asAssistant('notebook.retire', { noteID: kept.noteID });
  await ctx.asAssistant('notebook.forget', { noteID: gone.noteID, version: 1 });

  const readAll = async () => ({
    list: await ctx.asAssistant('notebook.list', { include: 'all' }),
    kept: await ctx.asAssistant('notebook.read', { noteID: kept.noteID }),
    gone: await ctx.asAssistant('notebook.read', { noteID: gone.noteID }),
    keptVersions: await ctx.asAssistant('notebook.versions', { noteID: kept.noteID }),
    goneVersions: await ctx.asAssistant('notebook.versions', { noteID: gone.noteID }),
  });

  const live = await readAll();

  await ctx.restart({ projectionVersion: 'rebuild' });

  const rebuilt = await readAll();

  expect(rebuilt).toStrictEqual(live);
});

test('it keeps no note text, tag or link reason in the store files while every note stays readable', async () => {
  const ctx = await setupTest();

  const quince = await ctx.asAssistant('notebook.write', {
    title: 'Quince SYNTH-TITLE-4417',
    body: 'Simmer SYNTH-BODY-8821.',
    tags: ['synthtag-3307'],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.edit', {
    noteID: quince.noteID,
    body: 'Strain SYNTH-EDIT-5512.',
  });

  const pantry = await ctx.asAssistant('notebook.write', {
    title: 'Pantry',
    body: 'Shelf SYNTH-PRIVATE-7719.',
    tags: [],
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: quince.noteID,
    to: { kind: 'note', noteID: pantry.noteID },
    type: 'related',
    reason: 'Stored SYNTH-REASON-6604.',
  });

  const read = await ctx.asAssistant('notebook.read', { noteID: quince.noteID });
  const text = await ctx.readStoreText();

  expect(read).toMatchObject({
    kind: 'found',
    note: {
      title: 'Quince SYNTH-TITLE-4417',
      body: 'Strain SYNTH-EDIT-5512.',
      tags: ['synthtag-3307'],
      links: [{ reason: 'Stored SYNTH-REASON-6604.' }],
    },
  });

  expect({
    noteID: text.includes(quince.noteID),
    sensitive: [
      'SYNTH-TITLE-4417',
      'SYNTH-BODY-8821',
      'synthtag-3307',
      'SYNTH-EDIT-5512',
      'SYNTH-PRIVATE-7719',
      'SYNTH-REASON-6604',
    ].filter((sentinel) => text.includes(sentinel)),
  }).toStrictEqual({ noteID: true, sensitive: [] });
});

test('it fails a read of a note whose text is damaged, naming the event', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Seed order',
    body: 'Broad beans.',
    tags: [],
    isPrivate: false,
  });

  const event = ctx.readHistory().find((found) => found.kind === 'notebook.written');

  expect(event).toBeDefined();

  await ctx.damagePayload(event?.eventID ?? '');

  const result = await ctx.assistant().call('notebook.read', { noteID: written.noteID });

  expect(result).toStrictEqual({
    kind: 'failed',
    reason: expect.stringContaining(event?.eventID ?? 'the written event'),
  });
});

test('it fails a list that would show a note whose text is damaged', async () => {
  const ctx = await setupTest();

  await ctx.asAssistant('notebook.write', {
    title: 'Seed order',
    body: 'Broad beans.',
    tags: [],
    isPrivate: false,
  });

  const event = ctx.readHistory().find((found) => found.kind === 'notebook.written');

  expect(event).toBeDefined();

  await ctx.damagePayload(event?.eventID ?? '');

  const result = await ctx.assistant().call('notebook.list', {});

  expect(result).toStrictEqual({ kind: 'failed', reason: expect.stringContaining('damaged') });
});

test('it lists every note once across bounded pages, in the order of the whole list, ties included', async () => {
  const ctx = await setupTest();

  const first = await ctx.asAssistant('notebook.write', {
    title: 'Hinge',
    body: 'Oil it.',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.write', { title: 'Gutter', body: '', tags: [], isPrivate: true });

  await ctx.asAssistant('notebook.write', {
    title: 'Ladder',
    body: '',
    tags: [],
    isPrivate: false,
  });

  ctx.clock.advance(1000);

  const retired = await ctx.asAssistant('notebook.write', {
    title: 'Old paint',
    body: '',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.write', {
    title: 'Lantern',
    body: '',
    tags: [],
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.retire', { noteID: retired.noteID });

  ctx.clock.advance(1000);

  await ctx.asAssistant('notebook.write', {
    title: 'Mortar',
    body: '',
    tags: [],
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.forget', { noteID: first.noteID, version: 1 });

  const whole = await ctx.asAssistant('notebook.list', { include: 'all' });
  const page1 = await ctx.asAssistant('notebook.list', { include: 'all', limit: 2 });

  const page2 = await ctx.asAssistant('notebook.list', {
    include: 'all',
    limit: 2,
    after: { editedAtMs: page1[1]?.editedAtMs ?? 0, noteID: page1[1]?.noteID ?? '' },
  });

  const page3 = await ctx.asAssistant('notebook.list', {
    include: 'all',
    limit: 2,
    after: { editedAtMs: page2[1]?.editedAtMs ?? 0, noteID: page2[1]?.noteID ?? '' },
  });

  const page4 = await ctx.asAssistant('notebook.list', {
    include: 'all',
    limit: 2,
    after: { editedAtMs: page3[1]?.editedAtMs ?? 0, noteID: page3[1]?.noteID ?? '' },
  });

  expect({ count: whole.length, pages: [...page1, ...page2, ...page3, ...page4] }).toStrictEqual({
    count: 6,
    pages: whole,
  });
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

  const page2 = await ctx.asOwner('notebook.find', {
    text: 'jam',
    limit: 2,
    after: { editedAtMs: page1[1]?.editedAtMs ?? 0, noteID: page1[1]?.noteID ?? '' },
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

  const event = ctx
    .readHistory()
    .find((found) => found.kind === 'notebook.written' && found.subject.id === older.noteID);

  await ctx.damagePayload(event?.eventID ?? '');

  const result = await ctx.assistant().call('notebook.find', { text: 'jam', limit: 1 });

  expect(result).toStrictEqual({
    kind: 'done',
    value: [expect.objectContaining({ noteID: newer.noteID, title: 'Fig jam' })],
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

  const cited = ctx
    .readHistory()
    .find((found) => found.kind === 'notebook.written' && found.subject.id === hidden.noteID);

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

  const cited = ctx
    .readHistory()
    .find((found) => found.kind === 'notebook.written' && found.subject.id === draft.noteID);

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

test('it refuses the owner a link to a version written while its note was private', async () => {
  const ctx = await setupTest();

  const draft = await ctx.asAssistant('notebook.write', {
    title: 'Gift ideas',
    body: 'A kite for the birthday.',
    tags: [],
    isPrivate: true,
  });

  const cited = ctx
    .readHistory()
    .find((found) => found.kind === 'notebook.written' && found.subject.id === draft.noteID);

  await ctx.asAssistant('notebook.edit', {
    noteID: draft.noteID,
    body: 'Ask about the weekend.',
    isPrivate: false,
  });

  const open = await ctx.asOwner('notebook.write', {
    title: 'Week plan',
    body: 'Errands.',
    tags: [],
    isPrivate: false,
  });

  const linked = await ctx.asOwner('notebook.link', {
    fromNoteID: open.noteID,
    to: { kind: 'event', eventID: cited?.eventID ?? '' },
    type: 'cites',
  });

  expect(linked).toStrictEqual({ kind: 'not-found', which: 'to', noteIDs: [open.noteID] });
});

test('it refuses the owner a link to an event of a private note as if the event did not exist', async () => {
  const ctx = await setupTest();

  const hidden = await ctx.asAssistant('notebook.write', {
    title: 'Surprise',
    body: 'Party on Friday.',
    tags: [],
    isPrivate: true,
  });

  const open = await ctx.asOwner('notebook.write', {
    title: 'Week plan',
    body: 'Errands.',
    tags: [],
    isPrivate: false,
  });

  const cited = ctx
    .readHistory()
    .find((found) => found.kind === 'notebook.written' && found.subject.id === hidden.noteID);

  const linked = await ctx.asOwner('notebook.link', {
    fromNoteID: open.noteID,
    to: { kind: 'event', eventID: cited?.eventID ?? '' },
    type: 'cites',
  });

  expect(linked).toStrictEqual({ kind: 'not-found', which: 'to', noteIDs: [open.noteID] });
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

  const event = ctx
    .readHistory()
    .find((found) => found.kind === 'notebook.written' && found.subject.id === cited.noteID);

  await ctx.asAssistant('notebook.link', {
    fromNoteID: citing.noteID,
    to: { kind: 'event', eventID: event?.eventID ?? '' },
    type: 'cites',
    reason: 'Priced at SYNTH-QUOTE-5150.',
  });

  await ctx.asAssistant('notebook.forget', { noteID: cited.noteID, version: 1 });

  const read = await ctx.asAssistant('notebook.read', { noteID: citing.noteID });
  const text = await ctx.readStoreText();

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

  const stale = await ctx.asOwner('notebook.forget', { noteID: written.noteID, version: 1 });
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

test.each([
  [{ noteID: 'n', version: 0 }, 'set version to the version notebook.read returned'],
  [{ noteID: 'n', version: 1.5 }, 'set version to the version notebook.read returned'],
  [{ noteID: 'n', version: 1, extra: true }, 'remove extra; send only noteID and version'],
] as const)('it refuses the forget input %p', async (input, issue) => {
  const ctx = await setupTest();
  const result = await ctx.owner().call('notebook.forget', input);

  expect(result).toStrictEqual({ kind: 'invalid', issue });
});
