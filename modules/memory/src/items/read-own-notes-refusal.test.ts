import { expect, test } from 'bun:test';
import { readAskedID, readDone, readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';
import type { MemoryHostOptions } from '../test-utils/start-memory-host.ts';
import type { MemorySubject } from '../types.ts';

async function setupTest(options: Pick<MemoryHostOptions, 'asksBeforeAssistantChanges'> = {}) {
  const granted = new Set<string>();

  const ctx = await startMemoryHost({
    ...options,
    readOwnNotesGrant: (threadID) => granted.has(threadID),
  });

  return {
    ...ctx,
    granted,
    task: ctx.inThread('task-1'),
    writeFact: (subject: MemorySubject) =>
      readDoneValue(ctx.owner.act('memory.remember', { text: 'Answers too long', subject })),
  };
}

type TestContext = Awaited<ReturnType<typeof setupTest>>;

test('it tells a task without the grant to leave the note out or say it in its report', async () => {
  const ctx = await setupTest();

  const written = await ctx.task.act('memory.remember', {
    text: 'Answers too long',
    subject: 'self',
  });

  const recalled = await ctx.owner.act('memory.recall', {});

  expect({ written, items: readDone(recalled).items }).toStrictEqual({
    written: {
      kind: 'refused',
      actionID: expect.any(String),
      refusal: {
        code: 'OWN_NOTES_NOT_ALLOWED',
        message:
          'This task may not write notes about yourself, whose subject is self. Leave the note out, or say in your report what you would note.',
      },
      sentence: 'This task may not write notes about the assistant.',
    },
    items: [],
  });
});

test.each([
  {
    title: 'remembers a fact',
    prepare: (ctx: TestContext) =>
      Promise.resolve(() =>
        ctx.task.act('memory.remember', { text: 'Answers too long', subject: 'self' }),
      ),
  },
  {
    title: 'edits a fact',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return () =>
        ctx.task.act('memory.edit', { itemID: fact.itemID, version: 1, text: 'Answers briefly' });
    },
  },
  {
    title: 'moves a fact to the assistant',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('owner');

      return () =>
        ctx.task.act('memory.edit', { itemID: fact.itemID, version: 1, subject: 'self' });
    },
  },
  {
    title: 'moves a fact away from the assistant',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return () =>
        ctx.task.act('memory.edit', { itemID: fact.itemID, version: 1, subject: 'owner' });
    },
  },
  {
    title: 'retires a fact',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return () => ctx.task.act('memory.retire', { itemID: fact.itemID, version: 1 });
    },
  },
  {
    title: 'restores a fact',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      await ctx.owner.act('memory.retire', { itemID: fact.itemID, version: 1 });

      return () => ctx.task.act('memory.restore', { itemID: fact.itemID, version: 1 });
    },
  },
  {
    title: 'pins a fact',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return () => ctx.task.act('memory.pin', { itemID: fact.itemID, version: 1, isPinned: true });
    },
  },
  {
    title: 'unpins a fact',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      await ctx.owner.act('memory.pin', { itemID: fact.itemID, version: 1, isPinned: true });

      return () => ctx.task.act('memory.pin', { itemID: fact.itemID, version: 1, isPinned: false });
    },
  },
  {
    title: 'undoes a new fact',
    prepare: async (ctx: TestContext) => {
      await ctx.assistant.act('memory.remember', { text: 'Answers too long', subject: 'self' });

      const [notice = ''] = await ctx.readChangeIDs();

      return () => ctx.task.act('memory.undo', { notice });
    },
  },
  {
    title: 'undoes the move of a fact away from the assistant',
    prepare: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      await ctx.assistant.act('memory.edit', {
        itemID: fact.itemID,
        version: 1,
        subject: 'owner',
      });

      const changeIDs = await ctx.readChangeIDs();

      return () => ctx.task.act('memory.undo', { notice: changeIDs.at(-1) ?? '' });
    },
  },
])('it refuses a task that $title about the assistant, until it has the grant', async (row) => {
  const ctx = await setupTest();
  const act = await row.prepare(ctx);
  const before = await act();

  ctx.granted.add('task-1');

  const after = await act();

  expect([before, after]).toMatchObject([
    { kind: 'refused', refusal: { code: 'OWN_NOTES_NOT_ALLOWED' } },
    { kind: 'done' },
  ]);
});

test('it refuses every thread a fact about the assistant when memory has no port for that grant', async () => {
  const ctx = await startMemoryHost({ omitsOwnNotesPort: true });

  const written = await ctx
    .inThread('task-1')
    .act('memory.remember', { text: 'Answers too long', subject: 'self' });

  expect(written).toMatchObject({
    kind: 'refused',
    refusal: { code: 'OWN_NOTES_NOT_ALLOWED' },
  });
});

test('it lets a task without the grant write facts about you and about you both', async () => {
  const ctx = await setupTest();

  const written = await Promise.all([
    ctx.task.act('memory.remember', { text: 'Cycles to work', subject: 'owner' }),
    ctx.task.act('memory.remember', { text: 'Meets at noon', subject: 'shared' }),
  ]);

  expect(written).toMatchObject([{ kind: 'done' }, { kind: 'done' }]);
});

test('it judges a script by the task that started it', async () => {
  const ctx = await setupTest();

  ctx.granted.add('task-1');
  ctx.granted.add('script-2');

  const input = { text: 'Answers too long', subject: 'self' } as const;

  const written = await ctx.inThread('script-1', 'task-1').act('memory.remember', input);
  const refused = await ctx.inThread('script-2', 'task-2').act('memory.remember', input);

  expect([written, refused]).toMatchObject([
    { kind: 'done' },
    { kind: 'refused', refusal: { code: 'OWN_NOTES_NOT_ALLOWED' } },
  ]);
});

test('it refuses without a card, and opens a card for a task with the grant', async () => {
  const ctx = await setupTest({ asksBeforeAssistantChanges: true });

  const input = { text: 'Answers too long', subject: 'self' } as const;

  ctx.granted.add('task-2');

  const refused = await ctx.task.act('memory.remember', input);
  const held = await ctx.inThread('task-2').act('memory.remember', input);

  expect([refused.kind, held.kind]).toStrictEqual(['refused', 'asked']);
});

test.each([
  {
    title: 'a new fact',
    ask: (ctx: TestContext) =>
      ctx.task.act('memory.remember', { text: 'Answers too long', subject: 'self' }),
  },
  {
    title: 'an edit',
    ask: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return ctx.task.act('memory.edit', { itemID: fact.itemID, version: 1, text: 'Is brief' });
    },
  },
  {
    title: 'a retire',
    ask: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return ctx.task.act('memory.retire', { itemID: fact.itemID, version: 1 });
    },
  },
  {
    title: 'a pin',
    ask: async (ctx: TestContext) => {
      const fact = await ctx.writeFact('self');

      return ctx.task.act('memory.pin', { itemID: fact.itemID, version: 1, isPinned: true });
    },
  },
])('it changes nothing when you approve $title of a task that lost the grant', async (row) => {
  const ctx = await setupTest({ asksBeforeAssistantChanges: true });

  ctx.granted.add('task-1');

  const held = await row.ask(ctx);
  const before = await ctx.readChangeIDs();

  ctx.granted.delete('task-1');

  await ctx.approve(readAskedID(held));

  const after = await ctx.readChangeIDs();

  expect(after).toStrictEqual(before);
});

test('it never refuses you, also from inside a thread', async () => {
  const ctx = await setupTest();

  const you = ctx.host.capability({ id: 'owner', label: 'Owner' }, ['memory.remember'], {
    cause: [{ type: 'threads.thread', id: 'task-1' }],
  });

  const written = await you.act('memory.remember', { text: 'Answers too long', subject: 'self' });

  expect(written).toMatchObject({ kind: 'done' });
});
