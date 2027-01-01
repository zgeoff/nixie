import { expect, test } from 'bun:test';
import { readAskedID, readDone, readDoneValue } from '../../test-utils/read-done.ts';
import { readRecalled } from '../../test-utils/read-recalled.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

function setupTest() {
  return startMemoryHost({ startMs: 1_000_000 });
}

test('it points the assistant at a note for a text that is too long, and not you', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const long = { itemID: written.itemID, version: 1, text: 'x'.repeat(2001) };

  const yours = await ctx.owner.act('memory.edit', long);
  const seen = await ctx.assistant.act('memory.edit', long);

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

test('it writes a new version that keeps the fields the edit leaves out, and marks an assistant edit untrusted', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Lives on Elm Street',
      subject: 'owner',
      topic: 'home',
    }),
  );

  ctx.clock.advance(1000);

  const edited = await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  const recalled = await ctx.owner.act('memory.recall', {
    itemIDs: [written.itemID],
    includeHistory: true,
  });

  expect(readDone(edited)).toStrictEqual({
    kind: 'written',
    itemID: written.itemID,
    shortID: written.shortID,
    version: 2,
    wordsVersion: 2,
  });

  expect(readRecalled(recalled).items).toMatchObject([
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
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Lives on Elm Street',
      subject: 'owner',
    }),
  );

  await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  const stale = await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Lives on Pine Road',
  });

  expect(stale).toMatchObject({ kind: 'refused', refusal: { kind: 'stale' } });
});

test('it refuses an edit that changes nothing', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Lives on Elm Street',
      subject: 'owner',
    }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Lives on Elm Street',
  });

  expect(edited).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'unchanged',
      message: `Item ${written.shortID} says that already, so nothing changed.`,
    },
    sentence: 'The item is that way already.',
  });
});

test('it searches the new text of an edited item and not the old', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Lives on Elm Street',
      subject: 'owner',
    }),
  );

  await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  const elm = await ctx.assistant.act('memory.recall', { query: 'Elm' });
  const oak = await ctx.assistant.act('memory.recall', { query: 'Oak' });

  expect([readRecalled(elm).items, readRecalled(oak).items.map((item) => item.text)]).toStrictEqual(
    [[], ['Lives on Oak Avenue']],
  );
});

test('it closes the second of two held edits made from the same version once the first is approved', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Lives on Elm Street',
      subject: 'owner',
    }),
  );

  const toOak = await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Lives on Pine Road',
  });

  await ctx.approve(readAskedID(toOak));

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });
  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect({
    texts: readRecalled(recalled).items.map((item) => item.text),
    open: readDone(open),
  }).toStrictEqual({ texts: ['Lives on Oak Avenue'], open: [] });
});

test('it asks nobody about an edit from a version that is no longer current', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Lives on Elm Street',
      subject: 'owner',
    }),
  );

  const refused = await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 4,
    text: 'Lives on Oak Avenue',
  });

  expect(refused).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'stale',
      message: `Item ${written.shortID} is at version 1 now, not 4, so nothing changed. Read it again with memory_recall.`,
    },
    sentence: 'The item changed since it was read.',
  });
});

test('it leaves an edit open after a cited source is forgotten', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Lives on Elm Street',
      subject: 'owner',
    }),
  );

  const held = await ctx.assistant.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
    sourceIDs: [letter],
  });

  await ctx.forgetLetter(letter);

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect({ held: held.kind, open: readDone(open) }).toStrictEqual({
    held: 'asked',
    open: [expect.anything()],
  });
});

test('it names the edited item as the source of the result', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Lives on Elm Street',
      subject: 'owner',
    }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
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
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
    }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Waters the ferns on Fridays',
    sourceIDs: [{ type: 'letters.letter', id: crypto.randomUUID() }],
  });

  const named = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(edited).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-source' } });

  expect(readRecalled(named).items.map((item) => [item.version, item.text])).toStrictEqual([
    [1, 'Waters the ferns on Thursdays'],
  ]);
});

test('it keeps citing a source forgotten since, when an edit leaves from out', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      sourceIDs: [letter],
    }),
  );

  await ctx.forgetLetter(letter);

  const edited = await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Waters the ferns on Fridays',
  });

  const answer = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  const recalled = readRecalled(answer);

  expect(edited).toMatchObject({ kind: 'done' });

  expect(recalled.items.map((item) => [item.version, item.text, item.sources])).toStrictEqual([
    [2, 'Waters the ferns on Fridays', [{ source: letter, isForgotten: true, words: null }]],
  ]);
});

test('it keeps every source of the version it edits when an edit cites an empty from', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      sourceIDs: [letter],
    }),
  );

  await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Waters the ferns on Fridays',
    sourceIDs: [],
  });

  const answer = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  const recalled = readRecalled(answer);

  expect(recalled.items.map((item) => [item.version, item.sources])).toStrictEqual([
    [2, [{ source: letter, isForgotten: false, words: 'the letters.letter' }]],
  ]);
});

test('it keeps every source of the version it edits when an edit changes only the text', async () => {
  const ctx = await setupTest();
  const first = await ctx.writeLetter();
  const second = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      sourceIDs: [first, second],
    }),
  );

  await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Waters the ferns on Fridays',
  });

  const answer = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  const recalled = readRecalled(answer);

  expect(recalled.items.map((item) => [item.version, item.sources])).toStrictEqual([
    [
      2,
      [
        { source: first, isForgotten: false, words: 'the letters.letter' },
        { source: second, isForgotten: false, words: 'the letters.letter' },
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
      ...ctx.labels,
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      sourceIDs: [kept, alsoKept],
    }),
  );

  await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    text: 'Waters the ferns on Fridays',
    sourceIDs: [added, kept, alsoAdded, added],
  });

  const answer = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  const recalled = readRecalled(answer);

  expect(recalled.items.map((item) => item.sources)).toStrictEqual([
    [
      { source: kept, isForgotten: false, words: 'the letters.letter' },
      { source: alsoKept, isForgotten: false, words: 'the letters.letter' },
      { source: added, isForgotten: false, words: 'the letters.letter' },
      { source: alsoAdded, isForgotten: false, words: 'the letters.letter' },
    ],
  ]);
});

test('it keeps the old citation when an edit gives a new source and the version', async () => {
  const ctx = await setupTest();
  const original = await ctx.writeLetter();
  const added = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Makes spare pots on Fridays',
      subject: 'owner',
      sourceIDs: [original],
    }),
  );

  const edited = await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, sourceIDs: [added] }),
  );

  const found = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  const recalled = readRecalled(found);

  expect({
    version: edited.version,
    sources: recalled.items.map((item) => item.sources),
  }).toStrictEqual({
    version: 2,
    sources: [
      [
        { source: original, isForgotten: false, words: 'the letters.letter' },
        { source: added, isForgotten: false, words: 'the letters.letter' },
      ],
    ],
  });
});

test('it refuses an edit that cites only sources the item already keeps', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      sourceIDs: [letter],
    }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    sourceIDs: [letter],
  });

  expect(edited).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'unchanged',
      message: `Item ${written.shortID} says that already, so nothing changed.`,
    },
    sentence: 'The item is that way already.',
  });
});

test('it adds 5 sources to an item that already cites 20, with no refusal', async () => {
  const ctx = await setupTest();
  const letters = await Promise.all(Array.from({ length: 25 }, () => ctx.writeLetter()));

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
      sourceIDs: letters.slice(0, 20),
    }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    sourceIDs: letters.slice(20),
  });

  const answer = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  const recalled = readRecalled(answer);

  expect(readDone(edited).version).toBe(2);

  expect(recalled.items.map((item) => item.sources)).toStrictEqual([
    letters.map((letter) => ({ source: letter, isForgotten: false, words: 'the letters.letter' })),
  ]);
});

test('it refuses an edit whose sourceIDs name a forgotten record, and keeps the version', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Waters the ferns on Thursdays',
      subject: 'owner',
    }),
  );

  await ctx.forgetLetter(letter);

  const edited = await ctx.owner.act('memory.edit', {
    itemID: written.itemID,
    version: 1,
    sourceIDs: [letter],
  });

  const answer = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  const recalled = readRecalled(answer);

  expect(edited).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'unknown-source',
      message:
        'sourceIDs names a record that is unknown or forgotten. Set sourceIDs only to IDs the conversation or a tool result shows.',
    },
  });

  expect(recalled.items.map((item) => item.version)).toStrictEqual([1]);
});

test('it takes over the sources of the items it merges, and leaves those items active', async () => {
  const ctx = await setupTest();
  const letter = await ctx.writeLetter();

  const kept = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  const merged = await readDoneValue(
    ctx.owner.act('memory.remember', {
      ...ctx.labels,
      text: 'Likes heavy rain',
      subject: 'owner',
      sourceIDs: [letter],
    }),
  );

  await readDoneValue(
    ctx.owner.act('memory.edit', {
      itemID: kept.itemID,
      version: 1,
      text: 'Likes rain, the heavier the better',
      mergedItemIDs: [merged.itemID],
    }),
  );

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [kept.itemID, merged.itemID] });

  expect(
    readRecalled(recalled).items.map((item) => ({
      state: item.state,
      sources: item.sources.map((shown) => shown.source),
    })),
  ).toStrictEqual([
    { state: 'active', sources: [...ctx.labels.sourceIDs, letter] },
    { state: 'active', sources: [letter] },
  ]);
});

test('it stops calling a fact the words of the user once an edit adds a source that is not theirs', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  await readDoneValue(
    ctx.assistant.act('memory.edit', { itemID: written.itemID, version: 1, gist: 'rain' }),
  );

  const kept = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });
  const letter = await ctx.writeLetter();

  await readDoneValue(
    ctx.assistant.act('memory.edit', { itemID: written.itemID, version: 2, sourceIDs: [letter] }),
  );

  const joined = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect([...readRecalled(kept).items, ...readRecalled(joined).items]).toMatchObject([
    { writtenBy: 'owner', provenance: 'owner', wordsVersion: 1 },
    { writtenBy: 'owner', provenance: 'untrusted', wordsVersion: 1 },
  ]);
});

test("it judges the assistant's new words by the sources and by who began the turn", async () => {
  const turn = { isOwn: true };

  const ctx = await startMemoryHost({ probeOwnTurn: () => turn.isOwn });
  const message = await ctx.writeMessage();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Likes rain',
      subject: 'owner',
      sourceIDs: [message],
    }),
  );

  const readProvenanceNow = async () => {
    const recalled = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

    return readRecalled(recalled).items[0]?.provenance;
  };

  const first = await readProvenanceNow();

  turn.isOwn = false;

  await readDoneValue(
    ctx.assistant.act('memory.edit', { itemID: written.itemID, version: 1, text: 'Likes snow' }),
  );

  const outside = await readProvenanceNow();

  turn.isOwn = true;

  await readDoneValue(
    ctx.assistant.act('memory.edit', { itemID: written.itemID, version: 2, text: 'Likes hail' }),
  );

  expect([first, outside, await readProvenanceNow()]).toStrictEqual([
    'owner',
    'untrusted',
    'owner',
  ]);
});

test('it judges a merge over all the sources the item then has, whatever was said of the joined one', async () => {
  const ctx = await setupTest();
  const message = await ctx.writeMessage();

  const kept = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      ...ctx.labels,
      text: 'Likes rain',
      subject: 'owner',
      sourceIDs: [message],
    }),
  );

  const joined = await readDoneValue(
    ctx.owner.act('memory.remember', { ...ctx.labels, text: 'Likes fog', subject: 'owner' }),
  );

  await readDoneValue(
    ctx.assistant.act('memory.edit', {
      itemID: kept.itemID,
      version: 1,
      text: 'Likes rain and fog',
      mergedItemIDs: [joined.itemID],
    }),
  );

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [kept.itemID] });

  expect(readRecalled(recalled).items).toMatchObject([
    { text: 'Likes rain and fog', provenance: 'untrusted' },
  ]);
});

test('it makes a fact from elsewhere the words of the user once they correct it, and keeps that when the assistant files it', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.assistant.act('memory.remember', { ...ctx.labels, text: 'Likes rain', subject: 'owner' }),
  );

  await readDoneValue(
    ctx.owner.act('memory.edit', { itemID: written.itemID, version: 1, text: 'Likes snow' }),
  );

  await readDoneValue(
    ctx.assistant.act('memory.edit', { itemID: written.itemID, version: 2, topic: 'Weather' }),
  );

  const recalled = await ctx.owner.act('memory.recall', { itemIDs: [written.itemID] });

  expect(readRecalled(recalled).items).toMatchObject([
    { text: 'Likes snow', topic: 'Weather', provenance: 'owner', writtenBy: 'owner' },
  ]);
});
