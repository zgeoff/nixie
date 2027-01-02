import { expect, test } from 'bun:test';
import { forgetAndReadTraces } from '@heynixie/kernel/test-utils';
import { DAY_MS } from '../../constants.ts';
import { readDoneValue } from '../../test-utils/read-done.ts';
import { startMemoryHost } from '../../test-utils/start-memory-host.ts';

async function setupTest() {
  const ctx = await startMemoryHost({ startMs: 100 * DAY_MS });

  return {
    ...ctx,
    remember: (gist: string) =>
      readDoneValue(
        ctx.assistant.act('memory.remember', {
          ...ctx.labels,
          text: `About the ${gist}`,
          gist,
          subject: 'owner',
        }),
      ),
  };
}

test('it lists what no search brought up in the days asked, and leaves out new items', async () => {
  const ctx = await setupTest();
  const kettle = await ctx.remember('kettle');

  await ctx.remember('ladder');
  await ctx.assistant.act('memory.recall', { query: 'ladder' });

  ctx.clock.advance(3 * DAY_MS);

  await ctx.remember('new teapot');

  const unused = await readDoneValue(ctx.assistant.act('memory.list-unused', { days: 2 }));
  const recent = await readDoneValue(ctx.assistant.act('memory.list-unused', { days: 5 }));

  expect({ unused, recent: recent.items }).toStrictEqual({
    unused: {
      items: [
        {
          itemID: kettle.itemID,
          shortID: kettle.shortID,
          gist: 'kettle',
          topic: 'Misc',
          subject: 'owner',
          version: 1,
          usage: 'never came up',
          agentID: 'assistant',
          isSystem: false,
        },
        expect.objectContaining({
          gist: 'ladder',
          usage: 'came up 1 time (1 in searches), last 3 days ago',
        }),
      ],
      total: 2,
      sinceMs: 100 * DAY_MS,
      after: null,
    },
    recent: [],
  });
});

test('it dates the counts from a recall by ID, which brings nothing up', async () => {
  const ctx = await setupTest();
  const kettle = await ctx.remember('kettle');

  await ctx.assistant.act('memory.recall', { itemIDs: [kettle.itemID] });

  ctx.clock.advance(3 * DAY_MS);

  await ctx.assistant.act('memory.recall', { itemIDs: [kettle.itemID] });

  const unused = await readDoneValue(ctx.assistant.act('memory.list-unused', { days: 2 }));

  expect({
    usages: unused.items.map((item) => item.usage),
    sinceMs: unused.sinceMs,
  }).toStrictEqual({ usages: ['never came up'], sinceMs: 100 * DAY_MS });
});

test('it keeps the historical gist in the lists that the assistant read', async () => {
  const ctx = await setupTest();
  const kettle = await ctx.remember('copper kettle');

  ctx.clock.advance(3 * DAY_MS);

  await ctx.assistant.act('memory.list-unused', { days: 1 });
  await ctx.assistant.act('memory.recall', { topic: 'Misc' });

  await ctx.assistant.act('memory.context', {
    threadID: 'thread-1',
    opens: true,
    text: '',
    given: [],
  });

  const traces = await forgetAndReadTraces(ctx, {
    words: 'copper kettle',
    forget: () =>
      ctx.owner.act('memory.forget', {
        items: [{ itemID: kettle.itemID, version: 1, state: 'active' }],
      }),
  });

  expect(traces.after).toContain('log: kernel.action-settled');
});
