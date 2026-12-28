import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildLoopFeature } from '../build-loop-feature.ts';
import type { ResultPage } from '../reads/read-result-page.ts';
import { parseResultPage } from '../test-utils/parse-result-page.ts';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

async function setupTest(options: GardenOptions = {}) {
  const ctx = await startGarden(options);

  return {
    ...ctx,

    // Digs beds in one turn, each with a tool use of its own.
    dig: async (...beds: readonly string[]) => {
      ctx.script(...beds.map((bed) => ({ toolUses: [{ name: 'garden_dig', input: { bed } }] })), {
        text: 'Done.',
      });

      await ctx.say('Dig.');
      await ctx.settle();
    },
    readPage: async (input: Parameters<typeof ctx.readResults>[0]) => {
      const read = await ctx.readResults(input);

      invariant(read.kind === 'done', 'the results were refused');

      return parseResultPage(read.value);
    },
  };
}

test('it reads one page of the results that hold every word of a search, newest first', async () => {
  const ctx = await setupTest();

  await ctx.dig('north bean', 'south pea', 'east bean', 'west bean');

  const first = await ctx.readPage({ query: 'BEAN bed', limit: 2 });
  const second = await ctx.readPage({ query: 'BEAN bed', limit: 2, after: first.next ?? '' });

  expect([first, second].map((page) => page.results.map((result) => result.text))).toStrictEqual([
    [expect.toInclude('west bean'), expect.toInclude('east bean')],
    [expect.toInclude('north bean')],
  ]);
});

test('it finds a result from before a compaction', async () => {
  const ctx = await setupTest({ contextWindow: 100_000 });

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'rhubarb' } }] },
    {
      text: 'Dug.',
      usage: { inputTokens: 95_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: '<summary>A bed was dug.</summary>' },
    { text: 'Yes.' },
  );

  await ctx.say('Dig the rhubarb bed.');
  await ctx.settle();
  await ctx.say('Is it done?');
  await ctx.settle();

  const records = await ctx.readRecords();
  const page = await ctx.readPage({ query: 'rhubarb' });

  expect({
    isCompacted: records.some((record) => record.kind === 'compacted'),
    names: page.results.map((result) => result.name),
  }).toStrictEqual({ isCompacted: true, names: ['garden_dig'] });
});

test('it reads a 40,000-character result whole in pages under the byte limit', async () => {
  const bed = 'He said "go" 日本語\n😀 '.repeat(2000);

  const ctx = await setupTest();

  await ctx.dig(bed);

  const listed = await ctx.readPage({});

  const actionID = listed.results[0]?.actionID ?? '';
  const pages: ResultPage[] = [];
  let next: string | null = null;

  do {
    const page: ResultPage = await ctx.readPage({
      actionID,
      ...(next === null ? {} : { after: next }),
    });

    pages.push(page);

    next = page.next;
  } while (next !== null);

  const sizes = pages.map((page) => new TextEncoder().encode(JSON.stringify(page)).length);

  expect({
    listed: [listed.results[0]?.isCut, listed.results[0]?.text?.length],
    holdsAll: pages
      .map((page) => page.results[0]?.text ?? '')
      .join('')
      .includes(bed.trim()),
    isUnderLimit: Math.max(...sizes) <= 20_000,
  }).toStrictEqual({
    listed: [true, expect.toBeWithin(1990, 2001)],
    holdsAll: true,
    isUnderLimit: true,
  });
});

test('it distinguishes forgetting an action from losing its transcript result', () => {
  const loop = buildLoopFeature(
    new Map(),
    () => Promise.resolve(false),
    null,
    (text) => text,
  );

  const description = loop.feature.operations['agent.read-results'].description;

  expect(description).toInclude('Forgetting an action leaves its transcript result searchable.');
  expect(description).toInclude('expired, was erased or cannot be opened');
});

test('it keeps previous results in the transcript and in search', async () => {
  const ctx = await setupTest();

  await ctx.dig('north bean', 'south bean');

  const before = await ctx.readPage({});
  const forgotten = await ctx.forgetAction(before.results[0]?.actionID ?? '');

  invariant(forgotten.kind === 'done');

  expect(forgotten.value.erasedEvents).toBeGreaterThan(0);

  await ctx.settle();

  const listed = await ctx.readPage({});
  const found = await ctx.readPage({ query: 'bean' });

  expect({
    listed: listed.results.map((result) => result.text),
    found: found.results.map((result) => result.text),
  }).toStrictEqual({
    listed: [expect.toInclude('south bean'), expect.toInclude('north bean')],
    found: [expect.toInclude('south bean'), expect.toInclude('north bean')],
  });
});

test('it names the transcript that supplied the result', async () => {
  const ctx = await setupTest();

  await ctx.dig('north bean');

  const read = await ctx.readResults({});

  expect(read).toMatchObject({
    sources: expect.toIncludeAllMembers([{ type: 'agent.thread', id: 'bed' }]),
  });
});

test("it reads the acting thread's own results, and never another thread's", async () => {
  const ctx = await setupTest();

  await ctx.dig('north bean');

  const own = await ctx.readPage({});

  const actionID = own.results[0]?.actionID ?? '';

  expect([
    await ctx.readResults({}, 'other'),
    await ctx.readResults({ actionID }, 'other'),
    await ctx.readResults({}, null),
  ]).toStrictEqual([
    expect.toContainEntry(['value', { results: [], next: null }]),
    expect.toContainEntry(['refusal', { kind: 'unknown-result' }]),
    expect.toContainEntry(['refusal', { kind: 'no-thread' }]),
  ]);
});

test('it cuts a known secret that sits across the end of what a list shows', async () => {
  const secret = 'marrow-9931-marrow';

  const ctx = await setupTest({ secret });

  await ctx.dig(`${'x'.repeat(1985)}${secret}`);

  const page = await ctx.readPage({});

  expect(page.results[0]?.text).not.toInclude('marrow');
});

test('it refuses the cursor of another kind of read', async () => {
  const ctx = await setupTest();

  await ctx.dig('north');

  const answered = await ctx.readResults({ after: 'm12' });

  expect(answered).toMatchObject({ kind: 'invalid' });
});
