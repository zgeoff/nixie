import { expect, test } from 'bun:test';
import type { ContextAct } from '@heynixie/agent';
import { readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';
import { readMemoryContext } from './read-memory-context.ts';

async function setupTest() {
  const ctx = await startMemoryHost();

  const act: ContextAct = (operation, input) => ctx.assistant.actUnchecked(operation, input);

  return { ...ctx, act };
}

test("it hands the model loop a pinned block whose mark matches the loop's mark form", async () => {
  const ctx = await setupTest();

  const pinned = await readDoneValue(
    ctx.assistant.act('memory.remember', {
      text: 'Name is Robin',
      subject: 'owner',
      isPinned: true,
    }),
  );

  const blocks = await readMemoryContext({
    threadID: 'thread-1',
    text: 'hello',
    givenMarks: [],
    act: ctx.act,
  });

  expect(blocks).toStrictEqual([
    {
      title: 'Pinned memory',
      text: expect.stringContaining('written by the assistant] Name is Robin'),
      sources: [{ type: 'memory.item', id: pinned.itemID }],
      marks: [`memory:${pinned.itemID}@1`],
    },
  ]);

  expect(blocks[0]?.marks?.[0]).toMatch(/^[a-z]{1,32}:[\w-]{1,64}@\d+$/u);
});

test('it sends a pinned item once while the loop says the next request still carries it', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', {
    text: 'Name is Robin',
    subject: 'owner',
    isPinned: true,
  });

  const first = await readMemoryContext({
    threadID: 'thread-1',
    text: 'hello',
    givenMarks: [],
    act: ctx.act,
  });

  const second = await readMemoryContext({
    threadID: 'thread-1',
    text: 'and again',
    givenMarks: first.flatMap((block) => block.marks ?? []),
    act: ctx.act,
  });

  expect([first.length, second]).toStrictEqual([1, []]);
});

test('it sends every pinned item again once the loop carries none of them', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', {
    text: 'Name is Robin',
    subject: 'owner',
    isPinned: true,
  });

  await readMemoryContext({
    threadID: 'thread-1',
    text: 'hello',
    givenMarks: [],
    act: ctx.act,
  });

  const afterCompaction = await readMemoryContext({
    threadID: 'thread-1',
    text: 'hello',
    givenMarks: [],
    act: ctx.act,
  });

  expect(afterCompaction.map((block) => block.title)).toStrictEqual(['Pinned memory']);
});

test("it passes on only memory's own marks", async () => {
  const ctx = await setupTest();

  const pinned = await readDoneValue(
    ctx.owner.act('memory.remember', {
      text: 'Name is Robin',
      subject: 'owner',
      isPinned: true,
    }),
  );

  const blocks = await readMemoryContext({
    threadID: 'thread-1',
    text: 'hello',
    givenMarks: [
      ...Array.from({ length: 1000 }, (_unused, index) => `notebook:n${index}@1`),
      `memory:${pinned.itemID}@1`,
    ],
    act: ctx.act,
  });

  expect(blocks).toStrictEqual([]);
});

test('it keeps reading memory for a thread that carries more marks than the cap, and resends nothing it still carries', async () => {
  const ctx = await setupTest();

  const pinned = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Name is Robin', subject: 'owner', isPinned: true }),
  );

  const carried = Array.from({ length: 1500 }, (_unused, index) => `memory:old-${index}@1`);

  const blocks = await readMemoryContext({
    threadID: 'thread-1',
    text: 'hello',
    givenMarks: [...carried, `memory:${pinned.itemID}@1`],
    act: ctx.act,
  });

  expect(blocks).toStrictEqual([]);
});
