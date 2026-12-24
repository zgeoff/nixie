import { expect, test } from 'bun:test';
import { readAskedID, readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost({ startMs: 1_000_000 });
}

test('it writes a new version that keeps the fields the edit leaves out, and marks an assistant edit untrusted', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Lives on Elm Street',
      subject: 'owner',
      topic: 'home',
    }),
  );

  ctx.clock.advance(1000);

  const edited = await ctx.assistant.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  const recalled = await ctx.owner.act('memory.recall', {
    items: [written.itemID],
    includeHistory: true,
  });

  expect(readDone(edited)).toStrictEqual({
    kind: 'written',
    itemID: written.itemID,
    shortID: written.shortID,
    version: 2,
  });

  expect(readDone(recalled).items).toMatchObject([
    {
      text: 'Lives on Oak Avenue',
      topic: 'home',
      provenance: 'untrusted',
      createdAtMs: 1_000_000,
      editedAtMs: 1_001_000,
      history: [
        { version: 1, isRemoved: false, actorID: 'owner', text: 'Lives on Elm Street' },
        { version: 2, isRemoved: false, actorID: 'assistant', text: 'Lives on Oak Avenue' },
      ],
    },
  ]);
});

test('it refuses an edit from a version that is no longer current', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Lives on Elm Street', subject: 'owner' }),
  );

  await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  const stale = await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Pine Road',
  });

  expect(stale).toMatchObject({ kind: 'refused', refusal: { code: 'STALE_VERSION' } });
});

test('it refuses an edit that changes nothing', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Lives on Elm Street', subject: 'owner' }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Elm Street',
  });

  expect(edited).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      code: 'UNCHANGED',
      message: `item ${written.shortID} says that already, so nothing changed`,
    },
    sentence: 'The item is that way already.',
  });
});

test('it searches the new text of an edited item and not the old', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Lives on Elm Street', subject: 'owner' }),
  );

  await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  const elm = await ctx.assistant.act('memory.recall', { query: 'Elm' });
  const oak = await ctx.assistant.act('memory.recall', { query: 'Oak' });

  expect([readDone(elm).items, readDone(oak).items.map((item) => item.text)]).toStrictEqual([
    [],
    ['Lives on Oak Avenue'],
  ]);
});

test('it closes the second of two held edits made from the same version once the first is approved', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Lives on Elm Street', subject: 'owner' }),
  );

  const toOak = await ctx.assistant.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  await ctx.assistant.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Pine Road',
  });

  await ctx.approve(readAskedID(toOak));

  const recalled = await ctx.owner.act('memory.recall', { items: [written.itemID] });
  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect({
    texts: readDone(recalled).items.map((item) => item.text),
    open: readDone(open),
  }).toStrictEqual({ texts: ['Lives on Oak Avenue'], open: [] });
});

test('it asks nobody about an edit from a version that is no longer current', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Lives on Elm Street', subject: 'owner' }),
  );

  const refused = await ctx.assistant.act('memory.edit', {
    item: written.itemID,
    version: 4,
    text: 'Lives on Oak Avenue',
  });

  expect(refused).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      code: 'STALE_VERSION',
      message: `item ${written.shortID} is at version 1, not 4; recall it and try again`,
    },
    sentence: 'The item changed since it was read.',
  });
});

test('it closes the card of a held edit once a source it cites is forgotten', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Lives on Elm Street', subject: 'owner' }),
  );

  const held = await ctx.assistant.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
    from: [letter],
  });

  await ctx.forgetLetter(letter);

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect({ held: held.kind, open: readDone(open) }).toStrictEqual({ held: 'asked', open: [] });
});

test('it names the edited item as the source of the result', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Lives on Elm Street', subject: 'owner' }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  expect(edited).toMatchObject({
    kind: 'done',
    sources: [{ type: 'memory.item', id: written.itemID }],
  });
});

test('it refuses an edit that cites a record the log never held, and keeps the item as it was', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Waters the ferns on Thursdays', subject: 'owner' }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Waters the ferns on Fridays',
    from: [{ type: 'letters.letter', id: crypto.randomUUID() }],
  });

  const named = await ctx.owner.act('memory.recall', { items: [written.itemID] });

  expect(edited).toMatchObject({ kind: 'refused', refusal: { code: 'UNKNOWN_SOURCE' } });

  expect(readDone(named).items.map((item) => [item.version, item.text])).toStrictEqual([
    [1, 'Waters the ferns on Thursdays'],
  ]);
});

test('it keeps citing a source forgotten since, when an edit leaves from out', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      from: [letter],
    }),
  );

  await ctx.forgetLetter(letter);

  const edited = await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Waters the ferns on Fridays',
  });

  const recalled = await readDoneValue(ctx.owner.act('memory.recall', { items: [written.itemID] }));

  expect(edited).toMatchObject({ kind: 'done' });

  expect(recalled.items.map((item) => [item.version, item.text, item.sources])).toStrictEqual([
    [2, 'Waters the ferns on Fridays', [{ source: letter, isForgotten: true }]],
  ]);
});

test('it keeps every source of the version it edits when an edit cites an empty from', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      from: [letter],
    }),
  );

  await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Waters the ferns on Fridays',
    from: [],
  });

  const recalled = await readDoneValue(ctx.owner.act('memory.recall', { items: [written.itemID] }));

  expect(recalled.items.map((item) => [item.version, item.sources])).toStrictEqual([
    [2, [{ source: letter, isForgotten: false }]],
  ]);
});

test('it keeps every source of the version it edits when an edit changes only the text', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeLetter();
  const second = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      from: [first, second],
    }),
  );

  await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Waters the ferns on Fridays',
  });

  const recalled = await readDoneValue(ctx.owner.act('memory.recall', { items: [written.itemID] }));

  expect(recalled.items.map((item) => [item.version, item.sources])).toStrictEqual([
    [
      2,
      [
        { source: first, isForgotten: false },
        { source: second, isForgotten: false },
      ],
    ],
  ]);
});

test('it adds the sources an edit cites after the kept ones, each once, in the order cited', async () => {
  const ctx = await setupTest();
  const kept = await ctx.writeLetter();
  const alsoKept = await ctx.writeLetter();
  const added = await ctx.writeLetter();
  const alsoAdded = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      from: [kept, alsoKept],
    }),
  );

  await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Waters the ferns on Fridays',
    from: [added, kept, alsoAdded, added],
  });

  const recalled = await readDoneValue(ctx.owner.act('memory.recall', { items: [written.itemID] }));

  expect(recalled.items.map((item) => item.sources)).toStrictEqual([
    [
      { source: kept, isForgotten: false },
      { source: alsoKept, isForgotten: false },
      { source: added, isForgotten: false },
      { source: alsoAdded, isForgotten: false },
    ],
  ]);
});

test('it refuses an edit that cites only sources the item already keeps', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      from: [letter],
    }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    from: [letter],
  });

  expect(edited).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      code: 'UNCHANGED',
      message: `item ${written.shortID} says that already, so nothing changed`,
    },
    sentence: 'The item is that way already.',
  });
});

test('it adds 5 sources to an item that already cites 20, with no refusal', async () => {
  const ctx = await setupTest();
  const letters = await Promise.all(Array.from({ length: 25 }, () => ctx.writeLetter()));

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      from: letters.slice(0, 20),
    }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    from: letters.slice(20),
  });

  const recalled = await readDoneValue(ctx.owner.act('memory.recall', { items: [written.itemID] }));

  expect(readDone(edited).version).toBe(2);

  expect(recalled.items.map((item) => item.sources)).toStrictEqual([
    letters.map((letter) => ({ source: letter, isForgotten: false })),
  ]);
});

test('it refuses an edit whose from names a forgotten record, and keeps the version', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Waters the ferns on Thursdays', subject: 'owner' }),
  );

  await ctx.forgetLetter(letter);

  const edited = await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    from: [letter],
  });

  const recalled = await readDoneValue(ctx.owner.act('memory.recall', { items: [written.itemID] }));

  expect(edited).toMatchObject({
    kind: 'refused',
    refusal: {
      code: 'UNKNOWN_SOURCE',
      message:
        'from names a record that is unknown or forgotten. Set from only to IDs the conversation or a tool result shows.',
    },
  });

  expect(recalled.items.map((item) => item.version)).toStrictEqual([1]);
});
