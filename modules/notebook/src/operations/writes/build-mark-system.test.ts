import { expect, test } from 'bun:test';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

function setupTest() {
  return startNotebookTestHost();
}

test('it answers a read of a note another agent made as for one that does not exist', async () => {
  const ctx = await setupTest();
  const written = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });
  const refused = await ctx.asAssistantRefused('notebook.read', { noteID: written.noteID });

  expect(refused).toStrictEqual({ kind: 'not-found' });
});

test('it lists only the notes within reach, and says whose each is', async () => {
  const ctx = await setupTest();

  await ctx.asJuniper('notebook.write', { title: 'Mine alone', body: 'Sow beans.' });
  await ctx.asJuniper('notebook.write', { title: 'For all', body: 'Water.', isSystem: true });
  await ctx.asAssistant('notebook.write', { title: 'Own', body: 'Weed.' });

  const listed = await ctx.asAssistant('notebook.list', {});
  const system = await ctx.asOwner('notebook.list', { whose: 'system' });

  expect([
    listed.notes
      .toSorted((one, other) => one.title.localeCompare(other.title))
      .map((note) => [note.title, note.agentID, note.isSystem]),
    system.notes.map((note) => note.title),
  ]).toStrictEqual([
    [
      ['For all', 'juniper', true],
      ['Own', 'assistant', false],
    ],
    ['For all'],
  ]);
});

test('it shows a link to a note out of reach by its type alone', async () => {
  const ctx = await setupTest();
  const hidden = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });

  const shared = await ctx.asJuniper('notebook.write', {
    title: 'Plan',
    body: 'Water.',
    isSystem: true,
  });

  await ctx.asJuniper('notebook.link', {
    fromNoteID: shared.noteID,
    to: { type: 'notebook.note', id: hidden.noteID },
    type: 'related',
    reason: 'same bed',
  });

  const read = await ctx.asAssistant('notebook.read', { noteID: shared.noteID });
  const walked = await ctx.asAssistant('notebook.walk', { noteID: shared.noteID });

  const link = {
    type: 'related',
    item: null,
    reason: null,
    to: { type: 'notebook.note' },
    isHidden: true,
  } as const;

  expect([read.links, walked.records.length, walked.links]).toStrictEqual([
    [{ ...link, title: null, isGone: false, isPrivate: false }],
    1,
    [{ ...link, fromNoteID: shared.noteID }],
  ]);
});

test.each(['note', 'letter'] as const)(
  'it tells no more of a hidden %s once it is forgotten',
  async (kind) => {
    const ctx = await setupTest();
    const hidden = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });
    const letter = await ctx.writeLetter();

    const to = kind === 'note' ? ({ type: 'notebook.note', id: hidden.noteID } as const) : letter;

    ctx.hideLetter(letter);

    const shared = await ctx.asJuniper('notebook.write', {
      title: 'Plan',
      body: 'Water.',
      isSystem: true,
    });

    await ctx.asJuniper('notebook.link', {
      fromNoteID: shared.noteID,
      to: { type: to.type, id: to.id },
      type: 'related',
      reason: 'it names the beds',
    });

    await (kind === 'note'
      ? ctx.asOwner('notebook.forget', { noteID: hidden.noteID })
      : ctx.forgetLetter(letter));

    const read = await ctx.asAssistant('notebook.read', { noteID: shared.noteID });
    const walked = await ctx.asAssistant('notebook.walk', { noteID: shared.noteID });
    const broken = await ctx.asAssistant('notebook.list-broken-links', {});

    expect([read.links, walked.links, walked.gone, broken]).toMatchObject([
      [{ to: { type: to.type }, isHidden: true, reason: null, isGone: false }],
      [{ to: { type: to.type }, isHidden: true, reason: null }],
      [],
      { links: [], total: 0 },
    ]);
  },
);

test.each([true, false])(
  'it leaves a link to a note out of reach in place, with the note forgotten: %s',
  async (isForgotten) => {
    const ctx = await setupTest();
    const hidden = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });

    const shared = await ctx.asJuniper('notebook.write', {
      title: 'Plan',
      body: 'Water.',
      isSystem: true,
    });

    await ctx.asJuniper('notebook.link', {
      fromNoteID: shared.noteID,
      to: { type: 'notebook.note', id: hidden.noteID },
      type: 'related',
      reason: 'same bed',
    });

    if (isForgotten) {
      await ctx.asOwner('notebook.forget', { noteID: hidden.noteID });
    }

    const unlinked = await ctx.asAssistant('notebook.unlink', {
      fromNoteID: shared.noteID,
      to: hidden.noteID,
      type: 'related',
    });

    const read = await ctx.asOwner('notebook.read', { noteID: shared.noteID });

    expect([unlinked, read.links?.length]).toStrictEqual([{ kind: 'unchanged' }, 1]);
  },
);

test('it writes no note for an actor that is no agent', async () => {
  const ctx = await setupTest();
  const written = await ctx.asStranger('notebook.write', { title: 'Beds', body: 'Sow beans.' });
  const listed = await ctx.asOwner('notebook.list', {});

  expect([written.kind, listed.notes]).toStrictEqual(['failed', []]);
});

test('it refuses to forget a note through the log, whoever made it', async () => {
  const ctx = await setupTest();
  const written = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });

  const forgotten = await ctx.assistantForgetsSubject({
    type: 'notebook.note',
    id: written.noteID,
  });

  expect(forgotten).toMatchObject({
    kind: 'refused',
    refusal: { code: 'never-forgotten', endedBy: 'notebook' },
  });
});

test('it refuses a link to a note out of reach as one that does not exist', async () => {
  const ctx = await setupTest();
  const hidden = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });
  const own = await ctx.asAssistant('notebook.write', { title: 'Plan', body: 'Water.' });

  const refused = await ctx.asAssistantRefused('notebook.link', {
    fromNoteID: own.noteID,
    to: { type: 'notebook.note', id: hidden.noteID },
    type: 'cites',
  });

  expect(refused).toStrictEqual({ kind: 'no-target' });
});

test('it lets every agent read a note that its maker marks system', async () => {
  const ctx = await setupTest();
  const written = await ctx.asJuniper('notebook.write', { title: 'Beds', body: 'Sow beans.' });

  await ctx.asJuniper('notebook.mark-system', {
    items: [{ noteID: written.noteID, version: 1 }],
    isSystem: true,
  });

  const read = await ctx.asAssistant('notebook.read', { noteID: written.noteID });

  expect(read).toMatchObject({ agentID: 'juniper', isSystem: true, version: 1 });
});

test('it refuses to make another agent note agent level', async () => {
  const ctx = await setupTest();

  const written = await ctx.asJuniper('notebook.write', {
    title: 'Beds',
    body: 'Sow beans.',
    isSystem: true,
  });

  const refused = await ctx.asAssistantRefused('notebook.mark-system', {
    items: [{ noteID: written.noteID, version: 1 }],
    isSystem: false,
  });

  expect(refused).toStrictEqual({ kind: 'not-own' });
});

test('it refuses to forget a system note another agent made', async () => {
  const ctx = await setupTest();

  const written = await ctx.asJuniper('notebook.write', {
    title: 'Beds',
    body: 'Sow beans.',
    isSystem: true,
  });

  const refused = await ctx.asAssistantRefused('notebook.forget', { noteID: written.noteID });

  expect(refused).toStrictEqual({ kind: 'not-own' });
});

test.each([
  ['the thread heard of nothing when its agent could not read the note', false, false],
  ['the thread heard of a system note', true, true],
])('it forgets a note so that %s', async (_name, isSystem, isHeard) => {
  const ctx = await setupTest();

  const written = await ctx.asJuniper('notebook.write', {
    title: 'Beds',
    body: 'Sow beans.',
    isSystem,
  });

  await ctx.asOwner('notebook.forget', { noteID: written.noteID });

  const payloads = await ctx.readThreadPayloads();

  expect(JSON.stringify(payloads).includes(written.shortID)).toBe(isHeard);
});
