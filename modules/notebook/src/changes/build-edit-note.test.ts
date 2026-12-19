import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startNotebookTestHost } from '../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost({ startMs: Date.parse('2031-05-02T08:00:00.000Z') });
}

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
        actorID: ctx.actors.owner.id,
        isPrivate: false,
        title: 'Fence posts',
        body: 'Twelve posts.',
        tags: [],
      },
      {
        version: 2,
        eventID: expect.any(String),
        atMs: t0,
        actorID: ctx.actors.assistant.id,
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

test.each([
  [
    'an edit that keeps the note as it was',
    { body: 'Oats and rye.' },
    { kind: 'edited', version: 2 },
    { isPrivate: true },
  ],
  [
    'an edit that makes the note public',
    { isPrivate: false },
    { kind: 'unchanged', version: 1 },
    {},
  ],
] as const)(
  'it names the note as the source of %s, marked private unless it makes the note public',
  async (_name, change, outcome, marked) => {
    const ctx = await setupTest();
    const written = await ctx.asAssistant('notebook.write', { title: 'Shop', body: 'Oats.' });

    const result = await ctx
      .assistant()
      .act('notebook.edit', { noteID: written.noteID, ...change });

    expect(result).toStrictEqual({
      kind: 'done',
      actionID: expect.any(String),
      value: { ...outcome, noteID: written.noteID },
      sources: [{ type: 'notebook.note', id: written.noteID }],
      ...marked,
    });
  },
);

test('it names the note as the source of a stale edit, whose input holds new words', async () => {
  const ctx = await setupTest();
  const written = await ctx.asAssistant('notebook.write', { title: 'Shed', body: 'Rake.' });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, version: 1, body: 'Hoe.' });

  const result = await ctx.assistant().act('notebook.edit', {
    noteID: written.noteID,
    version: 1,
    body: 'Spade.',
  });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'stale', noteID: written.noteID, version: 2 },
    sources: [{ type: 'notebook.note', id: written.noteID }],
    isPrivate: true,
  });
});

test('it names the note as the source of an edit refused because the note is retired', async () => {
  const ctx = await setupTest();
  const written = await ctx.asAssistant('notebook.write', { title: 'Shed', body: 'Rake.' });

  await ctx.asAssistant('notebook.retire', { noteID: written.noteID });

  const result = await ctx.assistant().act('notebook.edit', {
    noteID: written.noteID,
    body: 'Spade.',
  });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { kind: 'retired', noteID: written.noteID },
    sources: [{ type: 'notebook.note', id: written.noteID }],
    isPrivate: true,
  });
});

test('it erases the record of a stale edit, with the words it carried, when the note is forgotten', async () => {
  const ctx = await setupTest();
  const written = await ctx.asAssistant('notebook.write', { title: 'Shed', body: 'Rake.' });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, version: 1, body: 'Hoe.' });

  const stale = await ctx.assistant().act('notebook.edit', {
    noteID: written.noteID,
    version: 1,
    body: 'Spade SYNTH-4410.',
  });

  invariant(stale.kind === 'done', 'the stale edit ran');

  await ctx.asAssistant('notebook.forget', { noteID: written.noteID, version: 2 });

  const history = await ctx.readHistory();

  expect(
    history
      .filter((event) => event.subjectID === stale.actionID)
      .map((event) => [event.kind, event.isErased]),
  ).toStrictEqual([
    ['kernel.action-started', true],
    ['kernel.action-ruled', true],
    ['kernel.action-ruled', true],
    ['kernel.action-described', true],
    ['kernel.action-settled', true],
    ['events.erased', false],
  ]);
});

test('it answers stale to an approval of a held edit once the note changed, though the card reads the same', async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Shed', body: 'Rake.' });
  const held = await ctx.holdForOwner('notebook.edit', { noteID: written.noteID, body: 'Spade.' });

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Hoe.' });

  const answered = await ctx.approveAsOwner(held);

  expect(answered).toMatchObject({ kind: 'done', value: { kind: 'stale' } });
});

test('it runs a held edit the owner approves while the note is unchanged', async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Shed', body: 'Rake.' });
  const held = await ctx.holdForOwner('notebook.edit', { noteID: written.noteID, body: 'Spade.' });
  const answered = await ctx.approveAsOwner(held);
  const read = await ctx.asOwner('notebook.read', { noteID: written.noteID });

  expect(answered).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done' } },
  });

  expect(read).toMatchObject({ note: { version: 2, body: 'Spade.' } });
});

test('it keeps private the words the assistant added in the same millisecond to a private note after a held edit that makes it public', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Birthday gift',
    body: 'A kite.',
    isPrivate: true,
  });

  const held = await ctx.holdForOwner('notebook.edit', {
    noteID: written.noteID,
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.edit', {
    noteID: written.noteID,
    body: 'A kite. SYNTH-7731 also the surprise trip.',
  });

  await ctx.approveAsOwner(held);

  const read = await ctx.asOwner('notebook.read', { noteID: written.noteID });

  expect(read).toStrictEqual({ kind: 'not-found' });
});

test('it leaves a private note private and unchanged when a held edit to it is approved after the note changed', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Birthday gift',
    body: 'A kite.',
    isPrivate: true,
  });

  const held = await ctx.holdForOwner('notebook.edit', {
    noteID: written.noteID,
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, body: 'A kite and a bike.' });
  await ctx.approveAsOwner(held);

  const read = await ctx.asAssistant('notebook.read', { noteID: written.noteID });

  expect(read).toMatchObject({ note: { version: 2, isPrivate: true, body: 'A kite and a bike.' } });
});

test('it shows the owner the same answer for a held edit of a changed private note as of a missing one', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Birthday gift',
    body: 'A kite.',
    isPrivate: true,
  });

  const gone = await ctx.asAssistant('notebook.write', { title: 'Old plan', body: 'Gone.' });

  await ctx.asAssistant('notebook.forget', { noteID: gone.noteID, version: 1 });

  const changed = await ctx.holdForOwner('notebook.edit', {
    noteID: written.noteID,
    isPrivate: false,
  });

  const missing = await ctx.holdForOwner('notebook.edit', {
    noteID: gone.noteID,
    isPrivate: false,
  });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, body: 'A kite and a bike.' });

  const answers = [await ctx.approveAsOwner(changed), await ctx.approveAsOwner(missing)];

  expect(answers.map((answer) => answer.kind === 'done' && answer.value)).toStrictEqual([
    { kind: 'answered', result: expect.objectContaining({ kind: 'done', value: null }) },
    { kind: 'answered', result: expect.objectContaining({ kind: 'done', value: null }) },
  ]);
});

test('it makes a private note public with its words as they stood when the owner approves a held edit of the unchanged note', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Birthday gift',
    body: 'A kite.',
    isPrivate: true,
  });

  const held = await ctx.holdForOwner('notebook.edit', {
    noteID: written.noteID,
    isPrivate: false,
  });

  await ctx.approveAsOwner(held);

  const read = await ctx.asOwner('notebook.read', { noteID: written.noteID });

  expect(read).toMatchObject({
    kind: 'found',
    note: { version: 2, isPrivate: false, title: 'Birthday gift', body: 'A kite.' },
  });
});

test('it offers an edit to the rules as a change that can be undone, since an edit back restores the text', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Shop',
    body: 'Oats.',
    tags: [],
  });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, body: 'Oats and rice.' });

  const judged = ctx.readJudged().filter((call) => call.operation === 'notebook.edit');

  expect(judged).toContainEqual({ operation: 'notebook.edit', undoable: true });
});

test("it hides a note from the owner, and answers not found to the owner's edit back, once the owner makes it private", async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Gate code', body: '4471.' });

  await ctx.asOwner('notebook.edit', { noteID: written.noteID, isPrivate: true });

  const read = await ctx.asOwner('notebook.read', { noteID: written.noteID });
  const editBack = await ctx.asOwner('notebook.edit', { noteID: written.noteID, isPrivate: false });

  expect({ read, editBack }).toStrictEqual({
    read: { kind: 'not-found' },
    editBack: { kind: 'not-found' },
  });
});

test('it lets only the assistant make public again a note the assistant made private', async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Gate code', body: '4471.' });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, isPrivate: true });

  const ownerBack = await ctx.asOwner('notebook.edit', {
    noteID: written.noteID,
    isPrivate: false,
  });

  const assistantBack = await ctx.asAssistant('notebook.edit', {
    noteID: written.noteID,
    isPrivate: false,
  });

  const read = await ctx.asOwner('notebook.read', { noteID: written.noteID });

  expect({ ownerBack, assistantBack, read }).toStrictEqual({
    ownerBack: { kind: 'not-found' },
    assistantBack: { kind: 'edited', noteID: written.noteID, version: 3 },
    read: {
      kind: 'found',
      note: expect.objectContaining({ title: 'Gate code', body: '4471.', isPrivate: false }),
    },
  });
});

test('it hides a note from the owner again when the assistant makes it private after the owner read it public', async () => {
  const ctx = await setupTest();

  const written = await ctx.asAssistant('notebook.write', {
    title: 'Gift',
    body: 'A red kite.',
    isPrivate: true,
  });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, isPrivate: false });
  await ctx.asOwner('notebook.read', { noteID: written.noteID });
  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, isPrivate: true });

  const read = await ctx.asOwner('notebook.read', { noteID: written.noteID });

  expect(read).toStrictEqual({ kind: 'not-found' });
});

test("it gives the owner back a public note's words when the owner edits them back", async () => {
  const ctx = await setupTest();
  const written = await ctx.asOwner('notebook.write', { title: 'Seeds', body: 'Beans.' });

  await ctx.asAssistant('notebook.edit', { noteID: written.noteID, body: 'Peas.' });
  await ctx.asOwner('notebook.edit', { noteID: written.noteID, body: 'Beans.' });

  const read = await ctx.asOwner('notebook.read', { noteID: written.noteID });

  expect(read).toStrictEqual({
    kind: 'found',
    note: expect.objectContaining({ body: 'Beans.', version: 3, isPrivate: false }),
  });
});
