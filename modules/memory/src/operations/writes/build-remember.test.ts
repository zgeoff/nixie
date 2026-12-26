import { expect, test } from 'bun:test';
import { readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost({ startMs: 1_000_000 });
}

test('it remembers an item with its labels, cited source and owner provenance', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'The Elm Street library closes at six on Sundays',
    subject: 'owner',
    sourceIDs: [letter],
    gist: 'library hours',
    topic: 'Town/Library',
    triggers: ['library'],
  });

  const itemID = readDone(written).itemID;

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [itemID] });

  expect(written).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      kind: 'written',
      itemID,
      shortID: expect.stringMatching(/^mem_/u),
      version: 1,
      wordsVersion: 1,
    },
    sources: [{ type: 'memory.item', id: itemID }],
    changed: expect.any(String),
  });

  expect(readRecalled(recalled).items).toStrictEqual([
    {
      itemID,
      shortID: readDone(written).shortID,
      version: 1,
      wordsVersion: 1,
      writtenBy: 'owner',
      threadID: null,
      model: null,
      isApproved: false,
      usage: 'never came up',
      state: 'active',
      subject: 'owner',
      provenance: 'owner',
      text: 'The Elm Street library closes at six on Sundays',
      gist: 'library hours',
      topic: 'Town/Library',
      triggers: ['library'],
      isPinned: false,
      untilMs: null,
      createdAtMs: 1_000_000,
      editedAtMs: 1_000_000,
      sources: [{ source: letter, isForgotten: false, words: 'the letters.letter' }],
    },
  ]);
});

test('it marks an item the assistant remembers as untrusted', async () => {
  const ctx = await setupTest();

  const written = await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'Cycles to work',
    subject: 'owner',
  });

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [readDone(written).itemID] });

  expect(readRecalled(recalled).items).toMatchObject([{ provenance: 'untrusted' }]);
});

test.each([
  {
    name: 'an invisible character',
    kind: 'invisible-character',
    text: `Likes${String.fromCodePoint(0x20_0b)}rain`,
  },
  { name: 'owner text over 2000 characters', kind: 'text-too-long', text: 'x'.repeat(2001) },
])('it refuses an item with $name', async (row) => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: row.text,
    subject: 'owner',
  });

  expect(written).toMatchObject({ kind: 'refused', refusal: { kind: row.kind } });
});

test('it points the assistant at a note for a text that is too long, and not you', async () => {
  const ctx = await setupTest();

  const long = { ...ctx.labels, text: 'x'.repeat(2001), subject: 'owner' as const };

  const yours = await ctx.owner.act('memory.remember', long);
  const seen = await ctx.assistant.act('memory.remember', long);

  expect([yours, seen]).toMatchObject([
    {
      kind: 'refused',
      refusal: {
        message: 'text is 1 characters over. Shorten it to at most 2000 for subject owner.',
      },
    },
    {
      kind: 'refused',
      refusal: {
        message:
          'text is 1 characters over. Shorten it to at most 2000 for subject owner. If you can write notes, use one for longer text.',
      },
    },
  ]);
});

test('it names the invisible character and its position in the refusal', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: `Likes${String.fromCodePoint(0x20_0b)}rain`,
    subject: 'owner',
  });

  expect(written).toMatchObject({
    refusal: { message: expect.stringContaining('U+200B at position 6') },
  });
});

test('it asks nobody to remember an item whose end time has passed', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });

  const written = await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'The plumber comes on Friday',
    subject: 'owner',
    until: 1_000_000,
  });

  expect(written).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { kind: 'until-passed', message: expect.any(String) },
    sentence: 'The end time has passed.',
  });
});

test('it closes the card of a held memory once the end time of the item passes', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });

  await ctx.assistant.act('memory.remember', {
    ...ctx.labels,
    text: 'The plumber comes on Friday',
    subject: 'owner',
    until: 1_030_000,
  });

  ctx.clock.advance(30_000);

  await ctx.runWorker('kernel.due');

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect(readDone(open)).toStrictEqual([]);
});

test('it refuses an end time that has already passed', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'The plumber comes on Friday',
    subject: 'owner',
    until: 1_000_000,
  });

  expect(written).toMatchObject({ kind: 'refused', refusal: { kind: 'until-passed' } });
});

test('it takes self text up to 6000 characters', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'x'.repeat(2001),
    subject: 'self',
  });

  expect(written).toMatchObject({ kind: 'done', value: { kind: 'written', version: 1 } });
});

test('it pins an item it remembers with isPinned', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Name is Robin',
    subject: 'owner',
    isPinned: true,
  });

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [readDone(written).itemID] });

  expect(readRecalled(recalled).items).toMatchObject([{ isPinned: true, version: 1 }]);
});

test('it refuses to remember an item that cites a record the log never held, and keeps nothing', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Waters the ferns on Thursdays',
    subject: 'owner',
    sourceIDs: [{ type: 'letters.letter', id: crypto.randomUUID() }],
  });

  const searched = await ctx.owner.act('memory.recall', { query: 'ferns' });

  expect(written).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-source' } });
  expect(readRecalled(searched).items).toStrictEqual([]);
});

test('it refuses a cited record of a type no feature declares', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    ...ctx.labels,
    text: 'Waters the ferns on Thursdays',
    subject: 'owner',
    sourceIDs: [{ type: 'mail.message', id: crypto.randomUUID() }],
  });

  expect(written).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-source' } });
});

test('it refuses a task that may not write notes about the assistant, also on an approved card', async () => {
  const ctx = await startMemoryHost({ allowsOwnNotes: false, asksBeforeAssistantChanges: true });

  const held = await ctx.inThread('task-1').act('memory.remember', {
    ...ctx.labels,
    text: 'Answers too long',
    subject: 'self',
  });

  expect(held).toMatchObject({ kind: 'refused', refusal: { kind: 'own-notes-not-allowed' } });
});

test('it refuses every task a note about the assistant when memory has no port for that grant', async () => {
  const ctx = await startMemoryHost({ omitsOwnNotesPort: true });

  const written = await ctx.inThread('task-1').act('memory.remember', {
    ...ctx.labels,
    text: 'Answers too long',
    subject: 'self',
  });

  expect(written).toMatchObject({ kind: 'refused', refusal: { kind: 'own-notes-not-allowed' } });
});

test('it keeps the thread and the model that wrote an item', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.inThread('task-1').act('memory.remember', {
      ...ctx.labels,
      text: 'Likes rain',
      subject: 'owner',
    }),
  );

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(readRecalled(recalled).items).toMatchObject([
    { writtenBy: 'assistant', threadID: 'task-1', model: 'scripted-1', provenance: 'untrusted' },
  ]);
});
