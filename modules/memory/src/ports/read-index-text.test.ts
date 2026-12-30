import { expect, test } from 'bun:test';
import { makeMemoryContext } from '../context/make-memory-context.ts';
import { readDoneValue } from '../test-utils/read-done.ts';
import { startMemoryHost } from '../test-utils/start-memory-host.ts';
import type { MemoryHostOptions } from '../test-utils/start-memory-host.ts';

async function setupTest(options: Pick<MemoryHostOptions, 'index'> = {}) {
  const ctx = await startMemoryHost(options);

  const readContext = makeMemoryContext({
    includesThread: () => true,
    includesNews: () => false,
    canRecall: true,
    relatedAfter: [],
    conversationThreadID: 'thread-1',
    nowMs: () => ctx.clock.now(),
    newID: () => 'fresh',
    ownerName: 'Robin',
  });

  return {
    ...ctx,
    remember: (text: string, gist: string, topic = ctx.labels.topic) =>
      readDoneValue(
        ctx.owner.act('memory.remember', { ...ctx.labels, topic, text, gist, subject: 'owner' }),
      ),
    readOpeningBlocks: () =>
      readContext(
        {
          threadID: 'thread-1',
          text: 'hello',
          zone: 'UTC',
          changed: [],
          epoch: 'epoch-1',
          givenItems: [],
          contextWindow: 0,
          model: 'orchard-large',
          opening: 'first',
          act: (operation, input) => ctx.assistant.actByName(operation, input),
        },
        AbortSignal.timeout(5000),
      ),
  };
}

test('it gives the same index as a transcript that opens', async () => {
  const ctx = await setupTest();

  await ctx.remember('The greenhouse vent opens at nine each morning', 'greenhouse vent hours');

  const text = await ctx.readIndexText();
  const blocks = await ctx.readOpeningBlocks();

  expect(blocks.map((block) => block.text)).toStrictEqual([text ?? 'no index']);
});

test('it leaves out a retired item', async () => {
  const ctx = await setupTest();

  await ctx.remember('The greenhouse vent opens at nine each morning', 'greenhouse vent hours');

  const gone = await ctx.remember('The pond pump runs on Tuesdays', 'pond pump day');

  await readDoneValue(ctx.owner.act('memory.retire', { itemID: gone.itemID, version: 1 }));

  const text = await ctx.readIndexText();

  expect({
    kept: text?.includes('greenhouse vent hours'),
    retired: text?.includes('pond pump day'),
  }).toStrictEqual({ kept: true, retired: false });
});

test('it names no memory_recall to a reader that can’t call it', async () => {
  const ctx = await setupTest();

  await ctx.remember('The pond pump runs on Tuesdays', 'pond pump day');

  const text = await ctx.readIndexText(false);

  expect(text).not.toContain('memory_recall');
});

test('it takes a secret out of the index', async () => {
  const ctx = await setupTest();

  ctx.writeSecret('sample-mint-lantern');

  await ctx.remember('The shed code is written on the door', 'shed code sample-mint-lantern');

  const text = await ctx.readIndexText();

  expect(text).toContain('shed code [secret removed]');
});

test.each([
  {
    name: 'would wrap across two lines',
    secret: 'amber lantern mosaic pepper walnut',
    gist: 'the code inside the old tool shed door is amber lantern mosaic pepper walnut',
    topic: 'garden',
  },
  {
    name: 'would be cut at the line width',
    secret: 'sample-mint-lantern-orchard-pebble-willow-harbor-meadow-copper',
    gist: 'sample-mint-lantern-orchard-pebble-willow-harbor-meadow-copper',
    topic: 'allotment-greenhouse-potting-shed-keys',
  },
  {
    name: 'holds a double space',
    secret: 'amber  lantern',
    gist: 'shed code amber  lantern',
    topic: 'garden',
  },
  {
    name: 'was typed with a double space that the value lacks',
    secret: 'amber lantern',
    gist: 'shed code amber  lantern',
    topic: 'garden',
  },
  {
    name: 'is in a topic name',
    secret: 'amber  lantern',
    gist: 'shed code',
    topic: 'amber  lantern',
  },
])('it takes out a secret that $name, learned after the item was saved', async (row) => {
  const ctx = await setupTest();

  await ctx.remember('The shed code is written on the door', row.gist, row.topic);

  ctx.writeSecret(row.secret);

  const text = await ctx.readIndexText();
  const blocks = await ctx.readOpeningBlocks();

  expect([text, ...blocks.map((block) => block.text)]).toSatisfyAll(
    (index: string) => index.includes('[secret removed]') && !index.includes('lantern'),
  );
});

test('it takes a secret out of the heading that names the user', async () => {
  const ctx = await setupTest();

  await ctx.remember('The pond pump runs on Tuesdays', 'pond pump day');

  const shown = await ctx.readIndexText();

  const name = /About (?<name>.+):/u.exec(shown ?? '')?.groups?.['name'] ?? '';

  ctx.writeSecret(name);

  const text = await ctx.readIndexText();

  expect(text).toContain('About [secret removed]:');
});

test('it keeps two topics apart that differ only in their spaces', async () => {
  const ctx = await setupTest();

  await ctx.remember('The pond pump runs on Tuesdays', 'pond pump day', 'garden notes');
  await ctx.remember('The greenhouse vent opens at nine', 'greenhouse vent hours', 'garden  notes');

  const text = await ctx.readIndexText();

  expect(text?.match(/garden notes \(\d+\)/gu)).toStrictEqual([
    'garden notes (1)',
    'garden notes (1)',
  ]);
});

test.each([
  { name: 'memory is empty', options: {}, gists: [] },
  {
    name: 'the index is turned off',
    options: { index: { tokens: 0, openTopicItems: 25, topicPage: 200 } },
    gists: ['pond pump day'],
  },
])('it gives nothing while $name', async (row) => {
  const ctx = await setupTest(row.options);

  await Promise.all(row.gists.map((gist) => ctx.remember(gist, gist)));

  const text = await ctx.readIndexText();

  expect(text).toBeNull();
});
