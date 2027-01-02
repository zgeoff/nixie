import { expect, test } from 'bun:test';
import { readAskedID, readDone, readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';
import type { MemoryHostOptions } from '../test-utils/start-memory-host.ts';
import type { MemorySubject } from '../types.ts';

async function setupTest(options: Pick<MemoryHostOptions, 'asksBeforeAssistantChanges'> = {}) {
  const granted = new Set<string>();

  const ctx = await startMemoryHost({
    ...options,
    allowsOwnNotes: (threadID) => granted.has(threadID),
  });

  return {
    ...ctx,
    granted,
    thread: ctx.inThread('thread-1'),
    note: { ...ctx.labels, text: 'Answers too long', subject: 'self' } as const,
    writeFact: (subject: MemorySubject) =>
      readDoneValue(
        ctx.owner.act('memory.remember', {
          ...ctx.labels,
          isSystem: true,
          text: 'Answers too long',
          subject,
        }),
      ),
    readLastChangeID: async () => {
      const changeIDs = await ctx.readChangeIDs();

      return changeIDs.at(-1) ?? '';
    },
  };
}

type TestContext = Awaited<ReturnType<typeof setupTest>>;

test('it tells a thread without the grant to leave the note out or say it in its reply', async () => {
  const ctx = await setupTest();
  const written = await ctx.thread.act('memory.remember', ctx.note);
  const recalled = await ctx.owner.act('memory.recall', {});

  expect({ written, recalled: readDone(recalled) }).toMatchObject({
    written: {
      kind: 'refused',
      refusal: {
        kind: 'own-notes-not-allowed',
        message:
          'This thread may not write notes about yourself, whose subject is self. Leave the note out, or say in your reply what you would note.',
      },
      sentence: 'This thread may not write notes about the assistant.',
    },
    recalled: { items: [] },
  });
});

test.each([
  {
    title: 'edits a fact',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return () =>
        ctx.thread.act('memory.edit', { itemID: fact.itemID, version: 1, text: 'Answers briefly' });
    },
  },
  {
    title: 'moves a fact to the assistant',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('owner');

      return () =>
        ctx.thread.act('memory.edit', { itemID: fact.itemID, version: 1, subject: 'self' });
    },
  },
  {
    title: 'moves a fact away from the assistant',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return () =>
        ctx.thread.act('memory.edit', { itemID: fact.itemID, version: 1, subject: 'owner' });
    },
  },
  {
    title: 'retires a fact',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return () => ctx.thread.act('memory.retire', { itemID: fact.itemID, version: 1 });
    },
  },
  {
    title: 'restores a fact',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      await ctx.owner.act('memory.retire', { itemID: fact.itemID, version: 1 });

      return () => ctx.thread.act('memory.restore', { itemID: fact.itemID, version: 1 });
    },
  },
  {
    title: 'undoes a new fact',
    prepare: async (ctx: TestContext) => {
      await ctx.assistant.act('memory.remember', ctx.note);

      const [notice = ''] = await ctx.readChangeIDs();

      return () => ctx.thread.act('memory.undo', { notice });
    },
  },
  {
    title: 'undoes the move of a fact to you',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      await ctx.assistant.act('memory.edit', { itemID: fact.itemID, version: 1, subject: 'owner' });

      const notice = await ctx.readLastChangeID();

      return () => ctx.thread.act('memory.undo', { notice });
    },
  },
  {
    title: 'undoes the move of a fact to itself',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('owner');

      await ctx.assistant.act('memory.edit', { itemID: fact.itemID, version: 1, subject: 'self' });

      const notice = await ctx.readLastChangeID();

      return () => ctx.thread.act('memory.undo', { notice });
    },
  },
  {
    title: 'undoes a retire of a fact',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      await ctx.assistant.act('memory.retire', { itemID: fact.itemID, version: 1 });

      const notice = await ctx.readLastChangeID();

      return () => ctx.thread.act('memory.undo', { notice });
    },
  },
  {
    title: 'undoes a restore of a fact',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      await ctx.owner.act('memory.retire', { itemID: fact.itemID, version: 1 });
      await ctx.assistant.act('memory.restore', { itemID: fact.itemID, version: 1 });

      const notice = await ctx.readLastChangeID();

      return () => ctx.thread.act('memory.undo', { notice });
    },
  },
  {
    title: 'undoes a merge that moved a fact to you',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');
      const merged = await ctx.writeFact('owner');

      await ctx.assistant.act('memory.edit', {
        itemID: fact.itemID,
        version: 1,
        subject: 'owner',
        text: 'Both like short answers',
        mergedItemIDs: [merged.itemID],
      });

      const notice = await ctx.readLastChangeID();

      return () => ctx.thread.act('memory.undo', { notice });
    },
  },
])('it refuses a thread that $title about the assistant, until it has the grant', async (row) => {
  const ctx = await setupTest();
  const act = await row.prepare(ctx);
  const before = await act();

  ctx.granted.add('thread-1');

  const after = await act();

  expect([before, after]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'own-notes-not-allowed' } },
    { kind: 'done' },
  ]);
});

test('it lets a thread without the grant write facts about you and about you both', async () => {
  const ctx = await setupTest();

  const written = await Promise.all([
    ctx.thread.act('memory.remember', { ...ctx.note, text: 'Cycles to work', subject: 'owner' }),
    ctx.thread.act('memory.remember', { ...ctx.note, text: 'Meets at noon', subject: 'shared' }),
  ]);

  expect(written).toMatchObject([{ kind: 'done' }, { kind: 'done' }]);
});

test('it judges a script by the thread that started it', async () => {
  const ctx = await setupTest();

  ctx.granted.add('thread-1');
  ctx.granted.add('script-2');

  const written = await ctx.inThread('script-1', 'thread-1').act('memory.remember', ctx.note);
  const refused = await ctx.inThread('script-2', 'thread-2').act('memory.remember', ctx.note);

  expect([written, refused]).toMatchObject([
    { kind: 'done' },
    { kind: 'refused', refusal: { kind: 'own-notes-not-allowed' } },
  ]);
});

test('it opens a card for a thread with the grant alone', async () => {
  const ctx = await setupTest({ asksBeforeAssistantChanges: true });

  ctx.granted.add('thread-2');

  const refused = await ctx.thread.act('memory.remember', ctx.note);
  const held = await ctx.inThread('thread-2').act('memory.remember', ctx.note);

  expect([refused.kind, held.kind]).toStrictEqual(['refused', 'asked']);
});

test.each([
  {
    title: 'a new fact',
    ask: (ctx: TestContext) => ctx.thread.act('memory.remember', ctx.note),
  },
  {
    title: 'an edit',
    ask: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return ctx.thread.act('memory.edit', { itemID: fact.itemID, version: 1, text: 'Is brief' });
    },
  },
  {
    title: 'a retire',
    ask: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return ctx.thread.act('memory.retire', { itemID: fact.itemID, version: 1 });
    },
  },
])('it changes nothing when you approve $title of a thread that lost the grant', async (row) => {
  const ctx = await setupTest({ asksBeforeAssistantChanges: true });

  ctx.granted.add('thread-1');

  const held = await row.ask(ctx);
  const before = await ctx.readChangeIDs();

  ctx.granted.delete('thread-1');

  await ctx.approve(readAskedID(held));

  const after = await ctx.readChangeIDs();

  expect(after).toStrictEqual(before);
});

test('it never refuses you, also from inside a thread', async () => {
  const ctx = await setupTest();

  const you = ctx.host.capability({ id: 'owner', label: 'Owner' }, ['memory.remember'], {
    cause: [{ type: 'threads.thread', id: 'thread-1' }],
  });

  const written = await you.act('memory.remember', ctx.note);

  expect(written).toMatchObject({ kind: 'done' });
});
