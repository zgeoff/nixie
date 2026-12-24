import { expect, test } from 'bun:test';
import { readDone } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost({ startMs: 1_000_000 });
}

test('it remembers an item with its labels, cited source and owner provenance', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await ctx.owner.act('memory.remember', {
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
    value: { kind: 'written', itemID, shortID: expect.stringMatching(/^mem_/u), version: 1 },
    sources: [{ type: 'memory.item', id: itemID }],
    changed: expect.any(String),
  });

  expect(readDone(recalled).items).toStrictEqual([
    {
      itemID,
      shortID: readDone(written).shortID,
      version: 1,
      state: 'active',
      subject: 'owner',
      provenance: 'owner',
      text: 'The Elm Street library closes at six on Sundays',
      gist: 'library hours',
      topic: 'town/library',
      triggers: ['library'],
      isPinned: false,
      untilMs: null,
      createdAtMs: 1_000_000,
      editedAtMs: 1_000_000,
      sources: [{ source: letter, isForgotten: false }],
    },
  ]);
});

test('it marks an item the assistant remembers as untrusted', async () => {
  const ctx = await setupTest();

  const written = await ctx.assistant.act('memory.remember', {
    text: 'Cycles to work',
    subject: 'owner',
  });

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [readDone(written).itemID] });

  expect(readDone(recalled).items).toMatchObject([{ provenance: 'untrusted' }]);
});

test.each([
  {
    name: 'an invisible character',
    code: 'INVISIBLE_CHARACTER',
    text: `Likes${String.fromCodePoint(0x20_0b)}rain`,
  },
  { name: 'owner text over 2000 characters', code: 'TEXT_TOO_LONG', text: 'x'.repeat(2001) },
])('it refuses an item with $name', async (row) => {
  const ctx = await setupTest();
  const written = await ctx.owner.act('memory.remember', { text: row.text, subject: 'owner' });

  expect(written).toMatchObject({ kind: 'refused', refusal: { code: row.code } });
});

test('it names the invisible character and its position in the refusal', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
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
    text: 'The plumber comes on Friday',
    subject: 'owner',
    until: 1_000_000,
  });

  expect(written).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: { code: 'UNTIL_PASSED', message: expect.any(String) },
    sentence: 'The end time has passed.',
  });
});

test('it closes the card of a held memory once the end time of the item passes', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });

  await ctx.assistant.act('memory.remember', {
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
    text: 'The plumber comes on Friday',
    subject: 'owner',
    until: 1_000_000,
  });

  expect(written).toMatchObject({ kind: 'refused', refusal: { code: 'UNTIL_PASSED' } });
});

test('it takes self text up to 6000 characters', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    text: 'x'.repeat(2001),
    subject: 'self',
  });

  expect(written).toMatchObject({ kind: 'done', value: { kind: 'written', version: 1 } });
});

test('it pins an item it remembers with isPinned', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    text: 'Name is Robin',
    subject: 'owner',
    isPinned: true,
  });

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [readDone(written).itemID] });

  expect(readDone(recalled).items).toMatchObject([{ isPinned: true, version: 1 }]);
});

test('it refuses to remember an item that cites a record the log never held, and keeps nothing', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    text: 'Waters the ferns on Thursdays',
    subject: 'owner',
    sourceIDs: [{ type: 'letters.letter', id: crypto.randomUUID() }],
  });

  const searched = await ctx.owner.act('memory.recall', { query: 'ferns' });

  expect(written).toMatchObject({ kind: 'refused', refusal: { code: 'UNKNOWN_SOURCE' } });
  expect(readDone(searched).items).toStrictEqual([]);
});

test('it refuses a cited record of a type no feature declares', async () => {
  const ctx = await setupTest();

  const written = await ctx.owner.act('memory.remember', {
    text: 'Waters the ferns on Thursdays',
    subject: 'owner',
    sourceIDs: [{ type: 'mail.message', id: crypto.randomUUID() }],
  });

  expect(written).toMatchObject({ kind: 'refused', refusal: { code: 'UNKNOWN_SOURCE' } });
});
