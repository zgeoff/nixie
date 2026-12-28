import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startGarden } from '../test-utils/start-garden.ts';
import type { GardenOptions } from '../test-utils/types.ts';

async function setupTest(options: GardenOptions = {}) {
  const ctx = await startGarden(options);

  ctx.clock.advance(1000);

  return ctx;
}

test('it reads a turn that began and ended at the time where 2 stretches meet in the later one', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' });

  await ctx.say('First.');
  await ctx.settle();

  ctx.clock.advance(1000);

  const meetMs = ctx.clock.now();

  await ctx.say('Second.');
  await ctx.settle();

  const all = await ctx.readTurns();
  const earlier = await ctx.readTurns(0, meetMs);
  const later = await ctx.readTurns(meetMs);

  invariant(all.kind === 'done' && Array.isArray(all.value), 'the turns were read');

  expect({ count: all.value.length, earlier, later }).toStrictEqual({
    count: 2,
    earlier: { ...all, actionID: expect.anything(), value: [all.value[0]] },
    later: { ...all, actionID: expect.anything(), value: [all.value[1]] },
  });
});

test('it tells what a turn did, with no words', async () => {
  const ctx = await setupTest();

  ctx.script(
    { toolUses: [{ name: 'garden_dig', input: { bed: 'north' } }] },
    {
      text: 'Dug.',
      usage: { inputTokens: 61_200, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 40 },
    },
  );

  await ctx.say('Dig the north bed.');
  await ctx.settle();

  const turns = await ctx.readTurns();

  expect(turns).toMatchObject({
    kind: 'done',
    value: [
      {
        outcome: 'finished',
        endedAtMs: expect.toBeNumber(),
        replyID: expect.toBeString(),
        tools: [{ name: 'garden_dig', outcome: 'done', actionID: expect.toBeString() }],
        context: { tokens: expect.toBeWithin(61_200, 61_241), window: 200_000 },
        failedSummaries: 0,
        compaction: null,
        shownItems: [],
      },
    ],
  });
});

test('it tells a turn that ended silently from one with an empty reply', async () => {
  const ctx = await setupTest();

  ctx.script({ toolUses: [{ name: 'turn_end_silently', input: {} }] }, { text: '' });

  await ctx.say('Dig.');
  await ctx.settle();
  await ctx.say('Dig again.');
  await ctx.settle();

  const turns = await ctx.readTurns();

  expect(turns).toMatchObject({
    kind: 'done',
    value: [
      { outcome: 'finished', isSilent: true, tools: [] },
      { outcome: 'finished', isSilent: false },
    ],
  });
});

test('it leaves out the turns that ended by the time, and keeps the one that is open', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.clock.advance(1000);

  const reply = ctx.scriptHeld({ text: 'Again.' });

  await ctx.say('Hi again.');

  await reply.entered;

  const read = await ctx.readTurns(ctx.clock.now() - 500);

  reply.release();

  await ctx.settle();

  expect(read).toMatchObject({
    kind: 'done',
    value: [{ outcome: null, endedAtMs: null, replyID: null }],
  });
});

test('it reads the turns of an earlier stretch, and none that began at its end or later', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'One.' }, { text: 'Two.' }, { text: 'Three.' });

  await ctx.say('First.');
  await ctx.settle();

  ctx.clock.advance(1000);

  const sinceMs = ctx.clock.now() - 500;

  await ctx.say('Second.');
  await ctx.settle();

  ctx.clock.advance(1000);

  const untilMs = ctx.clock.now();

  await ctx.say('Third.');
  await ctx.settle();

  const all = await ctx.readTurns();
  const read = await ctx.readTurns(sinceMs, untilMs);

  invariant(all.kind === 'done' && Array.isArray(all.value), 'the turns were read');

  expect({ count: all.value.length, read }).toStrictEqual({
    count: 3,
    read: { ...all, actionID: expect.anything(), value: [all.value[1]] },
  });
});

test('it reads a turn that began before the later time and ended after it', async () => {
  const ctx = await setupTest();

  const reply = ctx.scriptHeld({ text: 'Done at last.' });

  await ctx.say('Dig slowly.');

  await reply.entered;

  ctx.clock.advance(1000);

  const untilMs = ctx.clock.now();

  ctx.clock.advance(1000);
  reply.release();

  await ctx.settle();

  ctx.script({ text: 'Later.' });

  await ctx.say('And now?');
  await ctx.settle();

  const read = await ctx.readTurns(0, untilMs);

  expect(read).toMatchObject({
    kind: 'done',
    value: [{ outcome: 'finished', endedAtMs: untilMs + 1000 }],
  });
});

test('it tells what the summary that a turn opened with left', async () => {
  const ctx = await setupTest({ contextWindow: 100_000 });

  ctx.script(
    {
      text: 'Hello.',
      usage: { inputTokens: 95_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: '<summary>They said hi.</summary>' },
    {
      text: 'Again.',
      usage: { inputTokens: 4000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
  );

  await ctx.say('Hi.');
  await ctx.settle();
  await ctx.say('Hi again.');
  await ctx.settle();

  const turns = await ctx.readTurns();

  expect(turns).toMatchObject({
    value: [
      { compaction: null },
      {
        compaction: {
          cause: 'threshold',
          tokensBefore: expect.toBeWithin(95_000, 95_011),
          tokensAfter: expect.toBeWithin(4000, 4011),
        },
      },
    ],
  });
});

test('it counts the summaries that failed in a row by each turn', async () => {
  const ctx = await setupTest({ contextWindow: 100_000 });

  const full = { inputTokens: 95_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  ctx.script(
    { text: 'One.', usage: full },
    { fail: { error: 'invalid_request', detail: 'no' } },
    { text: 'Two.', usage: full },
    { fail: { error: 'invalid_request', detail: 'no' } },
    { text: 'Three.', usage: full },
    { text: '<summary>They counted.</summary>' },
    {
      text: 'Four.',
      usage: { inputTokens: 900, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
  );

  for (const words of ['one', 'two', 'three', 'four']) {
    await ctx.say(words);
    await ctx.settle();
  }

  const turns = await ctx.readTurns();

  expect(turns).toMatchObject({
    value: [
      { failedSummaries: 0 },
      { failedSummaries: 1 },
      { failedSummaries: 2 },
      { failedSummaries: 0 },
    ],
  });
});

test('it keeps the same transcript after a forget', async () => {
  const ctx = await setupTest({ contextWindow: 100_000 });

  const full = { inputTokens: 95_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 };

  ctx.script(
    { text: 'One.', usage: full },
    { fail: { error: 'invalid_request', detail: 'no' } },
    { text: 'Two.', usage: full },
    { text: 'Three.', usage: full },
    { fail: { error: 'invalid_request', detail: 'no' } },
    { text: 'Four.', usage: full },
  );

  const first = await ctx.say('one');

  await ctx.settle();
  await ctx.say('two');
  await ctx.settle();
  await ctx.forget(first);

  for (const words of ['three', 'four']) {
    await ctx.say(words);
    await ctx.settle();
  }

  const turns = await ctx.readTurns();

  expect(turns).toMatchObject({
    value: [
      { failedSummaries: 0 },
      { failedSummaries: 1 },
      { failedSummaries: 0 },
      { failedSummaries: 0 },
    ],
  });
});
