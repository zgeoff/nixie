import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { NOTE_SUBJECT_TYPE, PRIVATE_OPENED_KIND } from './constants.ts';
import { startNotebookTestHost } from './test-utils/start-notebook-test-host.ts';

// A private note with a word of its own in each place that can hold one, beside an ordinary note that
// links both ways with it, and a link from the private note to something forgotten.
async function setupTest() {
  const ctx = await startNotebookTestHost({ meanings: { quince: 1, heron: 1 } });
  const open = await ctx.asAssistant('notebook.write', { title: 'Orchard', body: 'Heron rows.' });

  const secret = await ctx.asAssistant('notebook.write', {
    title: 'SECRETTITLE quince',
    body: 'SECRETBODY quince',
    tags: ['SECRETTAG'],
    isPrivate: true,
  });

  const list = await ctx.asAssistant('notebook.write', {
    title: 'SECRETLIST',
    checklist: [{ text: 'SECRETITEM', detail: 'SECRETDETAIL', section: 'SECRETSECTION' }],
    isPrivate: true,
  });

  const letter = await ctx.writeLetter();

  const link = { type: 'related', reason: 'SECRETREASON' } as const;
  const openNote = { type: 'notebook.note', id: open.noteID } as const;
  const secretNote = { type: 'notebook.note', id: secret.noteID } as const;

  await ctx.asAssistant('notebook.link', { fromNoteID: open.noteID, to: secretNote, ...link });
  await ctx.asAssistant('notebook.link', { fromNoteID: secret.noteID, to: openNote, ...link });
  await ctx.asAssistant('notebook.link', { fromNoteID: secret.noteID, to: letter, ...link });
  await ctx.forgetLetter(letter);
  await ctx.indexAll();

  return { ...ctx, open, secret, list };
}

type Ctx = Awaited<ReturnType<typeof setupTest>>;

test('it shows the reason of a link to an own note after it is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.asOwner('notebook.forget', { noteID: ctx.secret.noteID });

  const input = { noteID: ctx.open.noteID };

  const read = await ctx.asOwner('notebook.read', input);
  const broken = await ctx.asOwner('notebook.list-broken-links', {});

  const link = {
    type: 'related',
    item: null,
    to: { type: 'notebook.note', id: ctx.secret.noteID },
  } as const;

  const shown = { ...link, title: null, isGone: true, isPrivate: false } as const;

  expect({
    links: read.kind === 'note' ? read.links : null,
    broken: broken.links,
  }).toStrictEqual({
    links: [{ ...shown, reason: 'SECRETREASON' }],
    broken: [
      {
        ...link,
        reason: 'SECRETREASON',
        fromNoteID: ctx.open.noteID,
        title: 'Orchard',
        editedAtMs: ctx.clock.now(),
        isPrivate: false,
      },
    ],
  });
});

test('it keeps earlier words of a private note in activity or in a kept result once you forget it', async () => {
  const ctx = await setupTest();

  const noteID = ctx.secret.noteID;

  await ctx.asAssistant('notebook.edit', { noteID, version: 1, append: ' SECRETEND' });
  await ctx.asAssistant('notebook.read', { noteID });
  await ctx.asAssistant('notebook.find', { query: 'quince' });
  await ctx.asAssistant('notebook.walk', { noteID });
  await ctx.asOwner('notebook.read', { noteID });

  const readWords = async () => {
    const activity = await ctx.owner().act('kernel.activity', {});

    invariant(activity.kind === 'done', 'the activity reads');

    const kept = await Promise.all(
      activity.value.records.map((record) =>
        ctx.owner().act('kernel.result', { actionID: record.id }),
      ),
    );

    const found = JSON.stringify([activity, kept]).match(/SECRET(?:TITLE|BODY|TAG|END)/gu);

    return [...new Set(found)].toSorted();
  };

  const before = await readWords();

  await ctx.asOwner('notebook.forget', { noteID });

  expect({ before, after: await readWords() }).toStrictEqual({
    before: ['SECRETBODY', 'SECRETEND', 'SECRETTAG', 'SECRETTITLE'],
    after: before,
  });
});

test.each(['owner', 'assistant'] as const)(
  'it gives %s through its ports the assistant’s own notes and their links',
  async (actor) => {
    const ctx = await setupTest();
    const linking = await ctx.readLinksTo(actor, [ctx.open.noteID], 'notebook.note');
    const text = await ctx.readText(actor, ctx.secret.noteID);

    expect({ total: linking.get(ctx.open.noteID)?.total ?? 0, text }).toStrictEqual({
      total: 1,
      text: { text: 'SECRETBODY quince' },
    });
  },
);

test('it includes own notes in reads and search, with links, excerpts and their flag', async () => {
  const ctx = await setupTest();
  const read = await ctx.asOwner('notebook.read', { noteID: ctx.secret.noteID });

  const listRead = await ctx.asOwner('notebook.read', {
    noteID: ctx.list.noteID,
    find: 'SECRETITEM',
  });

  const found = await ctx.asOwner('notebook.find', { query: 'SECRETBODY' });

  const near = await ctx.asOwner('notebook.find', {
    query: 'heron',
    by: 'meaning',
  });

  expect({
    title: read.kind === 'note' ? read.title : null,
    body: read.kind === 'note' ? read.body : 'missing',
    links: read.kind === 'note' ? read.links?.length : 0,
    matches: listRead.kind === 'note' ? listRead.matches : null,
    found: found.notes.map((note) => [note.title, note.match, note.isPrivate]),
    near: near.notes.map((note) => note.title).toSorted(),
  }).toStrictEqual({
    title: 'SECRETTITLE quince',
    body: 'SECRETBODY quince',
    links: 2,
    matches: [{ part: 1, text: expect.stringContaining('SECRETITEM') }],
    found: [['SECRETTITLE quince', expect.stringContaining('SECRETBODY'), true]],
    near: ['Orchard', 'SECRETTITLE quince'],
  });
});

test.each([
  ['notebook.read', { version: 1 }],
  ['notebook.read', { version: 9 }],
  ['notebook.versions', {}],
] as const)(
  'it reads a damaged private note as unknown in %s with %p',
  async (operation, input) => {
    const ctx = await startNotebookTestHost({ hasDamage: true });
    const note = await ctx.asAssistant('notebook.write', { title: 'Plan', body: 'First text.' });

    await ctx.asAssistant('notebook.edit', { noteID: note.noteID, version: 1, isPrivate: true });
    await ctx.damageNote(note.noteID);
    await ctx.restart();

    const refusal = await ctx.asOwnerRefused(operation, { noteID: note.noteID, ...input });

    expect(refusal).toStrictEqual({ kind: 'not-found' });
  },
);

test('it lists no private note that is damaged', async () => {
  const ctx = await startNotebookTestHost({ hasDamage: true });

  const note = await ctx.asAssistant('notebook.write', {
    title: 'Plan',
    body: 'First text.',
    isPrivate: true,
  });

  await ctx.damageNote(note.noteID);
  await ctx.restart();

  const listed = await ctx.asOwner('notebook.list', {});

  expect(listed.notes).toStrictEqual([]);
});

test('it reads an own note without recording an opening', async () => {
  const ctx = await setupTest();
  const before = await ctx.countNotebookEvents();

  const read = await ctx.asOwner('notebook.read', {
    noteID: ctx.secret.noteID,
    part: 'all',
  });

  expect({
    read,
    newEvents: (await ctx.countNotebookEvents()) - before,
  }).toStrictEqual({
    read: expect.objectContaining({
      kind: 'note',
      body: 'SECRETBODY quince',
    }),
    newEvents: 0,
  });
});

test('it opens a checklist with and without its checked items, and the text before it', async () => {
  const ctx = await setupTest();

  const noteID = ctx.list.noteID;

  await ctx.asAssistant('notebook.edit-checklist', {
    noteID,
    version: 1,
    changes: [{ check: 1 }, { add: 'Prune' }],
  });

  const latest = await ctx.asOwner('notebook.read', { noteID });

  const checked = await ctx.asOwner('notebook.read', {
    noteID,
    includeChecked: true,
  });

  const previous = await ctx.asOwner('notebook.read', { noteID, version: 1 });

  expect({ latest, checked, previous }).toStrictEqual({
    latest: expect.objectContaining({ kind: 'note', body: '- [ ] 2. Prune' }),
    checked: expect.objectContaining({
      kind: 'note',
      body: '- [ ] 2. Prune\n\n## SECRETSECTION\n- [x] 1. SECRETITEM\n  SECRETDETAIL',
    }),
    previous: expect.objectContaining({
      kind: 'note',
      body: '## SECRETSECTION\n- [ ] 1. SECRETITEM\n  SECRETDETAIL',
    }),
  });
});

test('it refuses to open a private note that is gone, has no such version, or is damaged', async () => {
  const ctx = await setupTest();

  const noteID = ctx.secret.noteID;

  const missing = await ctx.asOwnerRefused('notebook.read', {
    noteID,
    version: 9,
  });

  await ctx.damageNote(noteID);

  const damaged = await ctx.asOwnerRefused('notebook.read', { noteID });

  await ctx.asOwner('notebook.forget', { noteID: ctx.list.noteID });

  expect({
    missing,
    damaged,
    gone: await ctx.asOwnerRefused('notebook.read', { noteID: ctx.list.noteID }),
  }).toStrictEqual({
    missing: { kind: 'no-version', version: 1 },
    damaged: { kind: 'not-found' },
    gone: { kind: 'not-found' },
  });
});

test.each([
  [
    'notebook.write',
    () => ({ title: 'SECRETNEW', body: 'SECRETNEW', isPrivate: true }),
    ['SECRETNEW', 'SECRETNEW'],
  ],
  [
    'notebook.edit',
    (ctx: Ctx) => ({ noteID: ctx.secret.noteID, version: 1, append: ' SECRETNEW' }),
    ['SECRETTITLE', 'SECRETNEW'],
  ],
  [
    'notebook.edit-checklist',
    (ctx: Ctx) => ({ noteID: ctx.list.noteID, version: 1, changes: [{ check: 1 }] }),
    ['SECRETLIST', 'SECRETITEM'],
  ],
  [
    'notebook.link',
    (ctx: Ctx) => ({
      fromNoteID: ctx.open.noteID,
      to: { type: 'notebook.note', id: ctx.secret.noteID },
      type: 'cites',
      reason: 'SECRETNEW',
    }),
    ['SECRETTITLE', 'SECRETNEW'],
  ],
  [
    'notebook.unlink',
    (ctx: Ctx) => ({
      fromNoteID: ctx.open.noteID,
      to: ctx.secret.noteID,
      type: 'related',
    }),
    ['SECRETTITLE'],
  ],
  ['notebook.retire', (ctx: Ctx) => ({ noteID: ctx.secret.noteID }), ['SECRETTITLE']],
  ['notebook.forget', (ctx: Ctx) => ({ noteID: ctx.secret.noteID }), ['SECRETTITLE']],
] as const)(
  'it shows the words of a private note on the card of %s',
  async (name, build, words) => {
    const ctx = await setupTest();

    ctx.hold(name);

    await ctx.assistant().actByName(name, build(ctx));

    const [question] = await ctx.readOpenQuestions();

    const card = question?.description.kind === 'drawn' ? question.description.value : null;

    expect(JSON.stringify(card?.fields).match(/SECRET[A-Z]+/gu)).toStrictEqual([...words]);
  },
);

test('it counts links to and from an own note on an ordinary note’s forget card', async () => {
  const ctx = await setupTest();

  ctx.hold('notebook.forget');

  await ctx.assistant().act('notebook.forget', { noteID: ctx.open.noteID });

  const [question] = await ctx.readOpenQuestions();

  const card = question?.description.kind === 'drawn' ? question.description.value : null;

  expect({
    sentence: card?.sentence,
    fields: card?.fields,
  }).toStrictEqual({
    sentence: 'Forget a note, for good',
    fields: [
      { label: 'Note', value: 'Orchard' },
      { label: 'Version', value: '1' },
      { label: 'Versions that go', value: '1' },
      { label: 'Links that go', value: '1' },
      { label: 'Links to it that stay', value: '1' },
    ],
  });
});

test('it reads an earlier version of a note marked as the assistant’s own', async () => {
  const ctx = await startNotebookTestHost();
  const note = await ctx.asAssistant('notebook.write', { title: 'Plan', body: 'First text.' });

  await ctx.asAssistant('notebook.edit', { noteID: note.noteID, version: 1, isPrivate: true });

  const read = await ctx.asOwner('notebook.read', { noteID: note.noteID, version: 1 });

  expect(read).toStrictEqual(
    expect.objectContaining({
      kind: 'note',
      isPrivate: true,
      body: 'First text.',
    }),
  );
});

test('it keeps no title, text, tag or reason in the files of the store', async () => {
  const ctx = await startNotebookTestHost();

  const note = await ctx.asAssistant('notebook.write', {
    title: 'PLAINTITLE',
    body: 'PLAINBODY',
    tags: ['PLAINTAG'],
  });

  await ctx.asAssistant('notebook.write', {
    title: 'PLAINLIST',
    checklist: [{ text: 'PLAINITEM', detail: 'PLAINDETAIL', section: 'PLAINSECTION' }],
  });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: note.noteID,
    to: await ctx.writeLetter(),
    type: 'cites',
    reason: 'PLAINREASON',
  });

  const text = ctx.readStoreText();

  expect({
    noteID: text.includes(note.noteID),
    words: text.match(/PLAIN[A-Z]+/gu) ?? [],
  }).toStrictEqual({ noteID: true, words: [] });
});

test('it rebuilds the same notes and links from the log', async () => {
  const ctx = await startNotebookTestHost();
  const letter = await ctx.writeLetter();
  const written = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'x' });

  const noteID = written.noteID;

  await ctx.asAssistant('notebook.edit', { noteID, version: 1, isPrivate: true });
  await ctx.asAssistant('notebook.link', { fromNoteID: noteID, to: letter, type: 'cites' });
  await ctx.asAssistant('notebook.link', { fromNoteID: noteID, to: letter, type: 'disputes' });
  await ctx.asAssistant('notebook.unlink', { fromNoteID: noteID, to: letter.id, type: 'cites' });

  await ctx.testHost().write(ctx.notebookFeature(), (tx) =>
    tx.append({
      kind: PRIVATE_OPENED_KIND,
      subject: { type: NOTE_SUBJECT_TYPE, id: noteID },
      clear: { version: 2 },
    }),
  );

  await ctx.asAssistant('notebook.read', { noteID });

  const live = await ctx.asOwner('notebook.read', { noteID });

  await ctx.rebuild();

  const rebuilt = await ctx.asOwner('notebook.read', { noteID });

  expect(rebuilt).toStrictEqual(live);
});
