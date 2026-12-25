import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startNotebookTestHost } from '../../test-utils/start-notebook-test-host.ts';

async function setupTest() {
  const ctx = await startNotebookTestHost();
  const beds = await ctx.asAssistant('notebook.write', { title: 'Beds', body: 'Sow.' });
  const rows = await ctx.asAssistant('notebook.write', { title: 'Rows', body: 'Weed.' });

  const list = await ctx.asAssistant('notebook.write', {
    title: 'Jobs',
    checklist: [{ text: 'Sow' }, { text: 'Weed' }],
  });

  return { ...ctx, beds: beds.noteID, rows: rows.noteID, list: list.noteID };
}

test('it links once for each item, target and type, and replaces the reason', async () => {
  const ctx = await setupTest();

  const link = {
    fromNoteID: ctx.list,
    to: { type: 'notebook.note', id: ctx.rows },
    type: 'cites',
  } as const;

  const kinds = [
    await ctx.asAssistant('notebook.link', { ...link, item: 1 }),
    await ctx.asAssistant('notebook.link', { ...link, item: 2 }),
    await ctx.asAssistant('notebook.link', link),
    await ctx.asAssistant('notebook.link', { ...link, item: 1 }),
    await ctx.asAssistant('notebook.link', { ...link, item: 1, reason: 'same bed' }),
  ].map((linked) => linked.kind);

  const read = await ctx.asAssistant('notebook.read', { noteID: ctx.rows });

  expect({
    kinds,
    from: read.kind === 'note' ? read.linkedFrom?.map((found) => [found.item, found.reason]) : null,
  }).toStrictEqual({
    kinds: ['linked', 'linked', 'linked', 'unchanged', 'replaced'],
    from: [
      [2, null],
      [null, null],
      [1, 'same bed'],
    ],
  });
});

test.each([
  ['an item of a text', { item: 1 }, { kind: 'no-item', item: 1 }],
  [
    'a target that is not there, before the type',
    { to: { type: 'letters.letter', id: 'none' }, type: 'part-of' },
    { kind: 'no-target' },
  ],
  [
    'a message that never existed',
    { to: { type: 'threads.message', id: 'none' } },
    { kind: 'no-target' },
  ],
  [
    'a record that no link may point at',
    { to: { type: 'threads.thread', id: 'home' } },
    { kind: 'wrong-target' },
  ],
  ['a related link with no reason', { type: 'related' }, { kind: 'reason-required' }],
] as const)('it refuses %s', async (_what, input, refusal) => {
  const ctx = await setupTest();

  const refused = await ctx.asAssistantRefused('notebook.link', {
    fromNoteID: ctx.beds,
    to: { type: 'notebook.note', id: ctx.rows },
    type: 'cites',
    ...input,
  });

  expect(refused).toStrictEqual(refusal);
});

test('it refuses a link to nothing, also when the target was forgotten while the card waited', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const link = { fromNoteID: ctx.beds, to: letter, type: 'cites' } as const;

  ctx.hold('notebook.link');

  await ctx.assistant().act('notebook.link', link);

  const waiting = await ctx.readOpenQuestions();

  await ctx.forgetLetter(letter);

  const left = await ctx.readOpenQuestions();
  const again = await ctx.asAssistantRefused('notebook.link', link);
  const read = await ctx.asAssistant('notebook.read', { noteID: ctx.beds });

  expect({
    waiting: waiting.length,
    left: left.length,
    again,
    links: read.kind === 'note' ? read.linkCount : null,
  }).toStrictEqual({ waiting: 1, left: 0, again: { kind: 'no-target' }, links: 0 });
});

test('it refuses a new link to a retired note, and keeps the ones it had', async () => {
  const ctx = await setupTest();

  const link = { fromNoteID: ctx.beds, to: { type: 'notebook.note', id: ctx.rows } } as const;

  await ctx.asAssistant('notebook.link', { ...link, type: 'cites' });
  await ctx.asAssistant('notebook.retire', { noteID: ctx.rows });

  const refused = await ctx.asAssistantRefused('notebook.link', { ...link, type: 'part-of' });
  const read = await ctx.asAssistant('notebook.read', { noteID: ctx.beds });

  expect({
    refused,
    links: read.kind === 'note' ? read.links?.map((kept) => [kept.type, kept.title]) : null,
  }).toStrictEqual({ refused: { kind: 'no-target' }, links: [['cites', 'Rows']] });
});

test('it refuses a part-of link that closes a loop', async () => {
  const ctx = await setupTest();

  await ctx.asAssistant('notebook.link', {
    fromNoteID: ctx.beds,
    to: { type: 'notebook.note', id: ctx.rows },
    type: 'part-of',
  });

  const refused = await ctx.asAssistantRefused('notebook.link', {
    fromNoteID: ctx.rows,
    to: { type: 'notebook.note', id: ctx.beds },
    type: 'part-of',
  });

  expect(refused).toStrictEqual({ kind: 'loop' });
});

test('it refuses your yes to a waiting part-of link once your yes to another makes it a loop', async () => {
  const ctx = await setupTest();

  const beds = { type: 'notebook.note', id: ctx.beds } as const;
  const rows = { type: 'notebook.note', id: ctx.rows } as const;

  ctx.hold('notebook.link');

  await ctx.assistant().act('notebook.link', { fromNoteID: ctx.beds, to: rows, type: 'part-of' });

  const second = await ctx
    .assistant()
    .act('notebook.link', { fromNoteID: ctx.rows, to: beds, type: 'part-of' });

  invariant(second.kind === 'asked', 'the second link waits for you');

  await ctx.approve();

  const left = await ctx.readOpenQuestions();

  await ctx.approve();

  const ended = await ctx.assistant().act('kernel.result', { actionID: second.actionID });

  invariant(ended.kind === 'done', 'the result reads');

  expect({ left: left.length, result: ended.value.result }).toStrictEqual({
    left: 1,
    result: expect.objectContaining({ kind: 'refused', refusal: { kind: 'loop' } }),
  });
});

test('it leaves an edit that waits on you open, and your yes still works', async () => {
  const ctx = await setupTest();

  ctx.hold('notebook.edit');

  await ctx.assistant().act('notebook.edit', { noteID: ctx.beds, version: 1, title: 'Plots' });

  await ctx.asAssistant('notebook.link', {
    fromNoteID: ctx.beds,
    to: { type: 'notebook.note', id: ctx.rows },
    type: 'cites',
  });

  await ctx.approve();

  const read = await ctx.asOwner('notebook.read', { noteID: ctx.beds });

  const shown = read.kind === 'note' ? { title: read.title, version: read.version } : null;

  expect(shown).toStrictEqual({ title: 'Plots', version: 2 });
});

test('it unlinks one link, and one whose target is forgotten, and says when there was none', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const link = { fromNoteID: ctx.beds, to: letter, type: 'cites' } as const;

  await ctx.asAssistant('notebook.link', link);
  await ctx.asAssistant('notebook.link', { ...link, type: 'supersedes' });

  const unlink = { ...link, to: await ctx.readShortID(letter) };

  await ctx.forgetLetter(letter);

  const first = await ctx.asAssistant('notebook.unlink', unlink);
  const second = await ctx.asAssistant('notebook.unlink', unlink);
  const broken = await ctx.asAssistant('notebook.list-broken-links', {});

  expect({ first, second, left: broken.links.map((left) => left.type) }).toStrictEqual({
    first: { kind: 'unlinked' },
    second: { kind: 'unchanged' },
    left: ['supersedes'],
  });
});

test('it answers the same for the ID of another record and for an ID of nothing', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();
  const other = await ctx.writeLetter();

  await ctx.asAssistant('notebook.link', { fromNoteID: ctx.beds, to: letter, type: 'cites' });

  const unlink = { fromNoteID: ctx.beds, type: 'cites' } as const;

  const known = await ctx.asAssistant('notebook.unlink', {
    ...unlink,
    to: await ctx.readShortID(other),
  });

  const unknown = await ctx.asAssistant('notebook.unlink', { ...unlink, to: 'ltr_none' });
  const read = await ctx.asAssistant('notebook.read', { noteID: ctx.beds });

  expect({
    known,
    unknown,
    links: read.kind === 'note' ? read.linkCount : null,
  }).toStrictEqual({ known: { kind: 'unchanged' }, unknown: { kind: 'unchanged' }, links: 1 });
});

test('it names on the card what an unlink points at, and says when the note has no such link', async () => {
  const ctx = await setupTest();

  const rows = { type: 'notebook.note', id: ctx.rows } as const;

  await ctx.asAssistant('notebook.link', { fromNoteID: ctx.beds, to: rows, type: 'cites' });

  ctx.hold('notebook.unlink');

  const unlink = { fromNoteID: ctx.beds, to: await ctx.readShortID(rows) } as const;

  await ctx.assistant().act('notebook.unlink', { ...unlink, type: 'cites' });
  await ctx.assistant().act('notebook.unlink', { ...unlink, type: 'related' });

  const questions = await ctx.readOpenQuestions();

  const targets = questions.flatMap((question) =>
    question.description.kind === 'drawn'
      ? question.description.value.fields.filter((line) => line.label === 'To')
      : [],
  );

  expect(targets).toIncludeSameMembers([
    { label: 'To', value: 'Rows' },
    { label: 'To', value: 'no such link' },
  ]);
});
