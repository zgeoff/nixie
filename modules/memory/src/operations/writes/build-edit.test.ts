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

test('it makes no new version for an edit that changes nothing', async () => {
  const ctx = await setupTest();

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Lives on Elm Street', subject: 'owner' }),
  );

  const edited = await ctx.owner.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Elm Street',
  });

  expect(readDone(edited).version).toBe(1);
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

test('it applies the first of two approved edits made from the same version and refuses the second as stale', async () => {
  const ctx = await startMemoryHost({ startMs: 1_000_000, asksBeforeAssistantChanges: true });

  const written = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Lives on Elm Street', subject: 'owner' }),
  );

  const toOak = await ctx.assistant.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Oak Avenue',
  });

  const toPine = await ctx.assistant.act('memory.edit', {
    item: written.itemID,
    version: 1,
    text: 'Lives on Pine Road',
  });

  const first = await ctx.approve(readAskedID(toOak));
  const second = await ctx.approve(readAskedID(toPine));

  expect([first, second]).toMatchObject([
    { kind: 'done', value: { kind: 'answered', result: { kind: 'done', value: { version: 2 } } } },
    {
      kind: 'done',
      value: {
        kind: 'answered',
        result: { kind: 'refused', refusal: { code: 'STALE_VERSION' } },
      },
    },
  ]);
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

  expect(edited).toMatchObject({ kind: 'done' });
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
