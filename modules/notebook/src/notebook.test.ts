import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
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

  return { ...ctx, open, secret, list, letter };
}

type Ctx = Awaited<ReturnType<typeof setupTest>>;

test.each([
  ['notebook.list', () => ({})],
  ['notebook.list', () => ({ include: 'all', order: 'oldest' })],
  ['notebook.list', () => ({ tags: ['SECRETTAG'] })],
  ['notebook.find', () => ({ query: 'quince' })],
  ['notebook.find', () => ({ query: 'quince', by: 'words' })],
  ['notebook.find', () => ({ query: 'heron', by: 'meaning' })],
  ['notebook.find', () => ({ query: 'SECRETBODY SECRETITEM SECRETTAG' })],
  ['notebook.read', (ctx: Ctx) => ({ noteID: ctx.secret.noteID })],
  ['notebook.read', (ctx: Ctx) => ({ noteID: ctx.secret.noteID, version: 1, part: 'all' })],
  ['notebook.read', (ctx: Ctx) => ({ noteID: ctx.secret.noteID, find: 'SECRETBODY' })],
  ['notebook.read', (ctx: Ctx) => ({ noteID: ctx.list.noteID, includeChecked: true })],
  ['notebook.read', (ctx: Ctx) => ({ noteID: ctx.open.noteID })],
  ['notebook.versions', (ctx: Ctx) => ({ noteID: ctx.secret.noteID })],
  ['notebook.list-broken-links', () => ({})],
  ['notebook.walk', (ctx: Ctx) => ({ noteID: ctx.open.noteID, hops: 3 })],
  ['notebook.walk', (ctx: Ctx) => ({ noteID: ctx.secret.noteID })],
  [
    'notebook.list-linking',
    (ctx: Ctx) => ({ subject: { type: 'notebook.note', id: ctx.open.noteID } }),
  ],
  [
    'notebook.list-linking',
    (ctx: Ctx) => ({ subject: { type: 'letters.letter', id: ctx.letter.id } }),
  ],
  ['kernel.activity', () => ({})],
  ['kernel.questions', () => ({ state: 'open' })],
] as const)('it shows the user no word and no ID of a private note in %s', async (name, build) => {
  const ctx = await setupTest();
  const result = await ctx.owner().actByName(name, build(ctx));

  const text = JSON.stringify(result);

  expect({
    hasRun: result.kind === 'done' || result.kind === 'refused',
    words: text.match(/SECRET[A-Z]+/gu) ?? [],
  }).toStrictEqual({ hasRun: true, words: [] });
});

test('it leaves a private note out of the lists and counts of an ordinary note', async () => {
  const ctx = await setupTest();
  const listed = await ctx.asOwner('notebook.list', {});
  const read = await ctx.asOwner('notebook.read', { noteID: ctx.open.noteID });
  const broken = await ctx.asOwner('notebook.list-broken-links', {});
  const found = await ctx.asOwner('notebook.find', { query: 'quince heron' });

  expect({
    listed: listed.notes.map((note) => [note.noteID, note.linkedFromCount]),
    next: listed.next,
    links: read.kind === 'note' ? [read.linkCount, read.linkedFromCount] : null,
    broken,
    found: found.notes.map((note) => note.noteID),
  }).toStrictEqual({
    listed: [[ctx.open.noteID, 0]],
    next: null,
    links: [0, 0],
    broken: { links: [], total: 0 },
    found: [ctx.open.noteID],
  });
});

test('it keeps the reason of a link closed once the private note it points at is forgotten', async () => {
  const ctx = await setupTest();

  await ctx.asOwner('notebook.forget', { noteID: ctx.secret.noteID });

  const input = { noteID: ctx.open.noteID };

  const read = await ctx.asOwner('notebook.read', input);
  const broken = await ctx.asOwner('notebook.list-broken-links', {});
  const withPrivate = await ctx.asOwner('notebook.read', { ...input, showPrivate: true });

  const link = {
    type: 'related',
    item: null,
    to: { type: 'notebook.note', id: ctx.secret.noteID },
  } as const;

  const shown = { ...link, title: null, isGone: true, isPrivate: false } as const;

  expect({
    links: read.kind === 'note' ? read.links : null,
    broken: broken.links,
    withPrivate: withPrivate.kind === 'note' ? withPrivate.links : null,
  }).toStrictEqual({
    links: [{ ...shown, reason: null, isReasonHidden: true }],
    broken: [
      {
        ...link,
        reason: null,
        isReasonHidden: true,
        fromNoteID: ctx.open.noteID,
        title: 'Orchard',
        editedAtMs: ctx.clock.now(),
        isPrivate: false,
      },
    ],
    withPrivate: [{ ...shown, reason: 'SECRETREASON' }],
  });
});

test.each([
  ['notebook.read', (ctx: Ctx) => ({ noteID: ctx.open.noteID })],
  ['notebook.list-broken-links', () => ({})],
  ['notebook.walk', (ctx: Ctx) => ({ noteID: ctx.open.noteID })],
] as const)(
  'it folds what %s gave the assistant about a link to a forgotten private note',
  async (name, build) => {
    const ctx = await setupTest();

    await ctx.asOwner('notebook.forget', { noteID: ctx.secret.noteID });

    const given = await ctx.assistant().actByName(name, build(ctx));

    invariant('actionID' in given, 'the read ran');

    const record = await ctx.owner().actByName('kernel.result', { actionID: given.actionID });

    expect({
      hasReason: JSON.stringify(given).includes('SECRETREASON'),
      record: record.kind,
      words: JSON.stringify(record).match(/SECRET[A-Z]+/gu) ?? [],
    }).toStrictEqual({ hasReason: true, record: 'done', words: [] });
  },
);

test.each([
  ['notebook.versions', {}, 'done'],
  ['notebook.read', {}, 'done'],
  ['notebook.read', { version: 99 }, 'refused'],
  ['notebook.walk', {}, 'done'],
] as const)(
  'it folds which private note %s of the assistant opened, given %o',
  async (name, input, ending) => {
    const ctx = await setupTest();

    const noteID = ctx.secret.noteID;

    const given = await ctx.assistant().actByName(name, { noteID, ...input });

    invariant('actionID' in given, 'the read ran');

    const record = await ctx.owner().actByName('kernel.result', { actionID: given.actionID });

    expect({
      given: given.kind,
      record: record.kind,
      hasNoteID: JSON.stringify(record).includes(noteID),
    }).toStrictEqual({ given: ending, record: 'done', hasNoteID: false });
  },
);

test('it folds a read of a private note that is damaged', async () => {
  const ctx = await startNotebookTestHost({ hasDamage: true });

  const note = await ctx.asAssistant('notebook.write', {
    title: 'Hives',
    body: 'By the lane.',
    isPrivate: true,
  });

  await ctx.damageNote(note.noteID);

  const given = await ctx.assistant().act('notebook.read', { noteID: note.noteID });

  invariant(given.kind === 'refused', 'the read is refused');

  const record = await ctx.owner().actByName('kernel.result', { actionID: given.actionID });

  expect({
    refusal: given.refusal,
    hasNoteID: JSON.stringify(record).includes(note.noteID),
  }).toStrictEqual({
    refusal: { kind: 'not-found' },
    hasNoteID: false,
  });
});

test('it lists no note that links to a private note', async () => {
  const ctx = await setupTest();

  const subject = { type: 'notebook.note', id: ctx.secret.noteID } as const;

  const linking = await ctx.asOwner('notebook.list-linking', { subject });

  expect(linking).toStrictEqual({ notes: [] });
});

test.each(['owner', 'assistant'] as const)(
  'it gives %s through its ports only the private notes they may see',
  async (actor) => {
    const ctx = await setupTest();
    const linking = await ctx.readLinksTo(actor, [ctx.open.noteID], 'notebook.note');
    const text = await ctx.readText(actor, ctx.secret.noteID);

    const expected =
      actor === 'owner'
        ? { total: 0, text: null }
        : {
            total: 1,
            text: {
              subject: { type: 'notebook.note', id: ctx.secret.noteID },
              text: 'SECRETBODY quince',
              isPrivate: true,
            },
          };

    expect({ total: linking.get(ctx.open.noteID)?.total ?? 0, text }).toStrictEqual(expected);
  },
);

test('it shows the assistant everything, whatever showPrivate says', async () => {
  const ctx = await setupTest();
  const listed = await ctx.asAssistant('notebook.list', { showPrivate: false });

  const read = await ctx.asAssistant('notebook.read', {
    noteID: ctx.secret.noteID,
    showPrivate: false,
  });

  expect({
    listed: listed.notes.length,
    body: read.kind === 'note' ? read.body : null,
  }).toStrictEqual({ listed: 3, body: 'SECRETBODY quince' });
});

test('it shows the user the title and links of a private note with showPrivate, and never its text', async () => {
  const ctx = await setupTest();
  const read = await ctx.asOwner('notebook.read', { noteID: ctx.secret.noteID, showPrivate: true });

  const listRead = await ctx.asOwner('notebook.read', {
    noteID: ctx.list.noteID,
    showPrivate: true,
    find: 'SECRETITEM',
  });

  const found = await ctx.asOwner('notebook.find', { query: 'SECRETBODY', showPrivate: true });

  const near = await ctx.asOwner('notebook.find', {
    query: 'heron',
    by: 'meaning',
    showPrivate: true,
  });

  const shown = JSON.stringify([read, listRead, found, near]);

  expect({
    title: read.kind === 'note' ? read.title : null,
    body: read.kind === 'note' ? read.body : 'missing',
    links: read.kind === 'note' ? read.links?.length : 0,
    found: found.notes.map((note) => [note.title, note.match]),
    near: near.notes.map((note) => note.title).toSorted(),
    hidden: ['SECRETBODY', 'SECRETITEM', 'SECRETDETAIL', 'SECRETSECTION'].filter((word) =>
      shown.includes(word),
    ),
  }).toStrictEqual({
    title: 'SECRETTITLE quince',
    body: null,
    links: 2,
    found: [['SECRETTITLE quince', null]],
    near: ['Orchard', 'SECRETTITLE quince'],
    hidden: [],
  });
});

test('it hides the public versions of a note that is private now, and shows the old ones of a public one', async () => {
  const ctx = await startNotebookTestHost();
  const note = await ctx.asAssistant('notebook.write', { title: 'Plan', body: 'First text.' });

  await ctx.asAssistant('notebook.edit', { noteID: note.noteID, version: 1, isPrivate: true });

  const hidden = await ctx.asOwner('notebook.read', { noteID: note.noteID, version: 1 });

  await ctx.asAssistant('notebook.edit', { noteID: note.noteID, version: 2, isPrivate: false });

  const shown = await ctx.asOwner('notebook.read', { noteID: note.noteID, version: 1 });

  expect({ hidden, body: shown.kind === 'note' ? shown.body : null }).toStrictEqual({
    hidden: { kind: 'private', noteID: note.noteID },
    body: 'First text.',
  });
});

test.each([
  ['notebook.read', { version: 1 }],
  ['notebook.read', { version: 9 }],
  ['notebook.read', { version: 1, showPrivate: true }],
  ['notebook.versions', {}],
  ['notebook.open-private', { version: 1 }],
  ['notebook.open-private', { version: 9 }],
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

  const listed = await ctx.asOwner('notebook.list', { showPrivate: true });

  expect(listed.notes).toStrictEqual([]);
});

test('it opens a private note on purpose, and records when without a word of it', async () => {
  const ctx = await setupTest();

  const openedAtMs = ctx.clock.now();

  const first = await ctx.asOwner('notebook.open-private', { noteID: ctx.secret.noteID });

  ctx.clock.advance(60_000);

  const second = await ctx.asOwner('notebook.open-private', { noteID: ctx.secret.noteID });
  const seen = await ctx.asAssistant('notebook.read', { noteID: ctx.secret.noteID });

  expect({
    first,
    openedBeforeAtMs: second.openedBeforeAtMs,
    privateOpenedAtMs: seen.kind === 'note' ? seen.privateOpenedAtMs : null,
  }).toStrictEqual({
    first: {
      kind: 'opened',
      body: 'SECRETBODY quince',
      openItems: null,
      previousBody: null,
      openedBeforeAtMs: null,
    },
    openedBeforeAtMs: openedAtMs,
    privateOpenedAtMs: openedAtMs + 60_000,
  });
});

test('it moves the mark of an opened note once for a repeat of the same request', async () => {
  const ctx = await setupTest();

  const key = { once: 'open-1' };
  const input = { noteID: ctx.secret.noteID };
  const openedAtMs = ctx.clock.now();

  await ctx.owner().act('notebook.open-private', input, key);

  ctx.clock.advance(60_000);

  await ctx.owner().act('notebook.open-private', input, key);

  const seen = await ctx.asAssistant('notebook.read', input);

  const markedAtMs = seen.kind === 'note' ? seen.privateOpenedAtMs : null;

  expect(markedAtMs).toStrictEqual(openedAtMs);
});

test('it opens a checklist with and without its checked items, and the text before it', async () => {
  const ctx = await setupTest();

  const noteID = ctx.list.noteID;

  await ctx.asAssistant('notebook.edit-checklist', {
    noteID,
    version: 1,
    changes: [{ check: 1 }, { add: 'Prune' }],
  });

  const opened = await ctx.asOwner('notebook.open-private', { noteID });

  expect(opened).toStrictEqual({
    kind: 'opened',
    body: '- [ ] 2. Prune\n\n## SECRETSECTION\n- [x] 1. SECRETITEM\n  SECRETDETAIL',
    openItems: '- [ ] 2. Prune',
    previousBody: '## SECRETSECTION\n- [ ] 1. SECRETITEM\n  SECRETDETAIL',
    openedBeforeAtMs: null,
  });
});

test('it refuses to open a note that is not private, is gone, has no such version, or is damaged', async () => {
  const ctx = await setupTest();

  const noteID = ctx.secret.noteID;

  const missing = await ctx.asOwnerRefused('notebook.open-private', { noteID, version: 9 });
  const open = await ctx.asOwnerRefused('notebook.open-private', { noteID: ctx.open.noteID });

  await ctx.damageNote(noteID);

  const damaged = await ctx.asOwnerRefused('notebook.open-private', { noteID });

  await ctx.asOwner('notebook.forget', { noteID: ctx.list.noteID });

  expect({
    missing,
    open,
    damaged,
    gone: await ctx.asOwnerRefused('notebook.open-private', { noteID: ctx.list.noteID }),
  }).toStrictEqual({
    missing: { kind: 'no-version', version: 1 },
    open: { kind: 'not-private' },
    damaged: { kind: 'not-found' },
    gone: { kind: 'not-found' },
  });
});

test.each([
  ['notebook.write', () => ({ title: 'SECRETNEW', body: 'SECRETNEW', isPrivate: true })],
  [
    'notebook.edit',
    (ctx: Ctx) => ({ noteID: ctx.secret.noteID, version: 1, append: ' SECRETNEW' }),
  ],
  [
    'notebook.edit',
    (ctx: Ctx) => ({
      noteID: ctx.open.noteID,
      version: 1,
      append: ' SECRETNEW',
      isPrivate: true,
    }),
  ],
  [
    'notebook.edit',
    (ctx: Ctx) => ({
      noteID: ctx.secret.noteID,
      version: 1,
      changes: [{ find: 'SECRETBODY', replace: 'SECRETNEW' }],
      isPrivate: false,
    }),
  ],
  [
    'notebook.edit-checklist',
    (ctx: Ctx) => ({ noteID: ctx.list.noteID, version: 1, changes: [{ check: 1 }] }),
  ],
  [
    'notebook.link',
    (ctx: Ctx) => ({
      fromNoteID: ctx.open.noteID,
      to: { type: 'notebook.note', id: ctx.secret.noteID },
      type: 'cites',
      reason: 'SECRETNEW',
    }),
  ],
  [
    'notebook.unlink',
    (ctx: Ctx) => ({
      fromNoteID: ctx.open.noteID,
      to: { type: 'notebook.note', id: ctx.secret.noteID },
      type: 'related',
    }),
  ],
  ['notebook.retire', (ctx: Ctx) => ({ noteID: ctx.secret.noteID })],
  ['notebook.restore', (ctx: Ctx) => ({ noteID: ctx.secret.noteID })],
  ['notebook.forget', (ctx: Ctx) => ({ noteID: ctx.secret.noteID })],
] as const)(
  'it folds every private word on the card and the activity entry of %s',
  async (name, build) => {
    const ctx = await setupTest();

    ctx.hold(name);

    const asked = await ctx.assistant().actByName(name, build(ctx));
    const [question] = await ctx.readOpenQuestions();

    await ctx.approve();

    const activity = await ctx.owner().actByName('kernel.activity', {});

    const shown = JSON.stringify([question, activity]);

    expect({
      asked: asked.kind,
      drawn: question?.description.kind,
      words: shown.match(/SECRET[A-Z]+/gu) ?? [],
    }).toStrictEqual({ asked: 'asked', drawn: 'drawn', words: [] });
  },
);

test('it leaves the links of private notes out of the counts on the card of an ordinary note', async () => {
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
      { label: 'Links that go', value: '0' },
      { label: 'Links to it that stay', value: '0' },
    ],
  });
});

test.each(['full', 'short'] as const)(
  'it keeps a private note closed at its %s ID',
  async (form) => {
    const ctx = await setupTest();

    const noteID = form === 'full' ? ctx.secret.noteID : ctx.secret.shortID;

    const result = await ctx.owner().actByName('notebook.read', { noteID });

    expect(JSON.stringify(result)).not.toInclude('SECRET');
  },
);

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
  await ctx.asAssistant('notebook.unlink', { fromNoteID: noteID, to: letter, type: 'cites' });
  await ctx.asOwner('notebook.open-private', { noteID });
  await ctx.asAssistant('notebook.read', { noteID });

  const live = await ctx.asOwner('notebook.read', { noteID, showPrivate: true });

  await ctx.rebuild();

  const rebuilt = await ctx.asOwner('notebook.read', { noteID, showPrivate: true });

  expect(rebuilt).toStrictEqual(live);
});
