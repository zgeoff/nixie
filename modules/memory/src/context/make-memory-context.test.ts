import { expect, test } from 'bun:test';
import { readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';
import { makeMemoryContext } from './make-memory-context.ts';

async function setupTest() {
  const ctx = await startMemoryHost();

  const threads: string[] = [];

  const readContext = makeMemoryContext({
    act: (input) => {
      threads.push(input.threadID);

      return ctx.assistant.act('memory.context', input);
    },
    includesThread: (threadID) => threadID !== 'task-thread',
  });

  return { ...ctx, threads, readContext };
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

  const blocks = await ctx.readContext(
    {
      threadID: 'thread-1',
      text: 'hello',
      epoch: 'epoch-1',
      opened: null,
      contextWindow: 1000,
      given: [],
      givenMarks: [],
      cause: [],
    },
    new AbortController().signal,
  );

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

  const signal = new AbortController().signal;

  const first = await ctx.readContext(
    {
      threadID: 'thread-1',
      text: 'hello',
      epoch: 'epoch-1',
      opened: null,
      contextWindow: 1000,
      given: [],
      givenMarks: [],
      cause: [],
    },
    signal,
  );

  const second = await ctx.readContext(
    {
      threadID: 'thread-1',
      text: 'and again',
      epoch: 'epoch-1',
      opened: null,
      contextWindow: 1000,
      given: [],
      cause: [],
      givenMarks: first.flatMap((block) => block.marks ?? []),
    },
    signal,
  );

  expect([first.length, second]).toStrictEqual([1, []]);
});

test('it sends every pinned item again once the loop carries none of them', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', {
    text: 'Name is Robin',
    subject: 'owner',
    isPinned: true,
  });

  const signal = new AbortController().signal;

  await ctx.readContext(
    {
      threadID: 'thread-1',
      text: 'hello',
      epoch: 'epoch-1',
      opened: null,
      contextWindow: 1000,
      given: [],
      givenMarks: [],
      cause: [],
    },
    signal,
  );

  const afterCompaction = await ctx.readContext(
    {
      threadID: 'thread-1',
      text: 'hello',
      epoch: 'epoch-2',
      opened: null,
      contextWindow: 1000,
      given: [],
      givenMarks: [],
      cause: [],
    },
    signal,
  );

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

  const blocks = await ctx.readContext(
    {
      threadID: 'thread-1',
      text: 'hello',
      epoch: 'epoch-1',
      opened: null,
      contextWindow: 1000,
      given: [],
      cause: [],
      givenMarks: [
        ...Array.from({ length: 1000 }, (_unused, index) => `notebook:n${index}@1`),
        `memory:${pinned.itemID}@1`,
      ],
    },
    new AbortController().signal,
  );

  expect(blocks).toStrictEqual([]);
});

test('it reads no memory for a thread that has not opted in', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('memory.remember', {
    text: 'Name is Robin',
    subject: 'owner',
    isPinned: true,
  });

  const blocks = await ctx.readContext(
    {
      threadID: 'task-thread',
      text: 'hello',
      epoch: 'epoch-1',
      opened: null,
      contextWindow: 1000,
      given: [],
      givenMarks: [],
      cause: [],
    },
    new AbortController().signal,
  );

  expect({ blocks, threads: ctx.threads }).toStrictEqual({ blocks: [], threads: [] });
});

test('it keeps reading memory for a thread that carries more marks than the cap, and resends nothing it still carries', async () => {
  const ctx = await setupTest();

  const pinned = await readDoneValue(
    ctx.owner.act('memory.remember', { text: 'Name is Robin', subject: 'owner', isPinned: true }),
  );

  const carried = Array.from({ length: 1500 }, (_unused, index) => `memory:old-${index}@1`);

  const blocks = await ctx.readContext(
    {
      threadID: 'thread-1',
      text: 'hello',
      epoch: 'epoch-1',
      opened: null,
      contextWindow: 1000,
      given: [],
      cause: [],
      givenMarks: [...carried, `memory:${pinned.itemID}@1`],
    },
    new AbortController().signal,
  );

  expect(blocks).toStrictEqual([]);
});
