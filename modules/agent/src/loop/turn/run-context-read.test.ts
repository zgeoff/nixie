import { expect, test } from 'bun:test';
import type { ContextQuery } from '../../types.ts';
import { startGarden } from '../test-utils/start-garden.ts';

test('it continues with the other context when a reader stalls', async () => {
  const held = Promise.withResolvers<[]>();
  const signals: AbortSignal[] = [];

  const ctx = await startGarden({
    readContext: () => [
      (_query, signal) => {
        signals.push(signal);

        return held.promise;
      },
      () => Promise.resolve([{ title: 'Weather', text: 'A dry week ahead.', sources: [] }]),
    ],
  });

  try {
    ctx.script({ text: 'Water them.' });

    await ctx.say('How are the bulbs?');
    await ctx.settle();

    ctx.clock.advance(3000);

    await ctx.settle();

    const sent = JSON.stringify(ctx.requests[0]?.messages ?? []);

    expect(signals[0]?.aborted).toBe(true);
    expect(sent).toInclude('A dry week ahead.');
    expect(sent).toInclude('Part of your context failed to load');
  } finally {
    held.resolve([]);

    await ctx.settle();
  }
});

test('it calls off the context action when the source runs out of time', async () => {
  const held = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<AbortSignal>();
  const results: string[] = [];

  const ctx = await startGarden({
    readContext: () => [
      async (query) => {
        const result = await query.act('garden.look', {});

        results.push(result.kind);

        return [];
      },
    ],
  });

  ctx.hooks.looking = (signal) => {
    entered.resolve(signal);

    return held.promise;
  };

  const answer = ctx.scriptHeld({ text: 'It is sunny.' });

  try {
    await ctx.say('What is the weather?');

    const signal = await entered.promise;

    ctx.clock.advance(3000);

    await answer.entered;

    held.resolve();

    await ctx.settle();

    expect(signal.aborted).toBe(true);
    expect(results).toHaveLength(1);
    expect(results).not.toContain('done');
  } finally {
    held.resolve();
    answer.release();

    await ctx.settle();
  }
});

async function setupTest() {
  // Runs as the source is asked about a change, before it answers.
  const asking: { next: () => Promise<unknown> } = { next: () => Promise.resolve() };

  // Quotes each change back, and names no source for it.
  const readEarlier = async (query: ContextQuery) => {
    if (query.changed.length > 0) {
      await asking.next();
    }

    return query.changed.map((change) => ({
      title: 'Set before',
      text: `You set "${change.text}" on Sunday too.`,
      sources: [],
    }));
  };

  const garden = await startGarden({ readContext: () => [readEarlier] });

  return {
    ...garden,
    asking,

    // How many records hold the words in what the log can still open.
    countStored: async (words: string) => {
      const texts = await garden.readRecordTexts();

      return texts.filter((text) => text.includes(words)).length;
    },

    hasSent: (index: number, words: string) =>
      JSON.stringify(garden.requests.at(index)?.messages).includes(words),
  };
}

test('it erases a block that quotes what a late result changed, once the result is forgotten', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'It is set.' }, { text: 'Still here.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.hooks.changed = { operation: 'reminders.set', text: 'Post the letter' };

  const late = await ctx.tell('The reminder is set.');

  await ctx.settle();

  const before = await ctx.countStored('on Sunday too');

  const wasSent = ctx.hasSent(-1, 'on Sunday too');

  await ctx.forget(late);
  await ctx.say('Are you there?');
  await ctx.settle();

  const after = await ctx.countStored('on Sunday too');

  expect({
    before,
    wasSent,
    after,
    isSent: ctx.hasSent(-1, 'on Sunday too'),
  }).toStrictEqual({ before: 1, wasSent: true, after: 0, isSent: false });
});

test('it erases such a block when the result is forgotten after a restart', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Hello.' }, { text: 'It is set.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.hooks.changed = { operation: 'reminders.set', text: 'Post the letter' };

  const late = await ctx.tell('The reminder is set.');

  await ctx.settle();
  await ctx.restart();

  const before = await ctx.countStored('on Sunday too');

  await ctx.forget(late);

  const after = await ctx.countStored('on Sunday too');

  expect({ before, after }).toStrictEqual({
    before: 1,
    after: 0,
  });
});

test('it erases such a block when the result is forgotten after a summary, which keeps the block word for word', async () => {
  const ctx = await setupTest();

  ctx.script(
    {
      text: 'Hello.',
      usage: { inputTokens: 170_000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 10 },
    },
    { text: 'You greeted each other.' },
    { text: 'It is set.' },
    { text: 'Still here.' },
  );

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.hooks.changed = { operation: 'reminders.set', text: 'Post the letter' };

  const late = await ctx.tell('The reminder is set.');

  await ctx.settle();

  const kinds = await ctx.readRecordKinds();
  const before = await ctx.countStored('on Sunday too');

  const wasSent = ctx.hasSent(-1, 'on Sunday too');

  await ctx.forget(late);
  await ctx.say('Are you there?');
  await ctx.settle();

  const after = await ctx.countStored('on Sunday too');

  expect({
    isCompacted: kinds.includes('compacted'),
    before,
    wasSent,
    after,
    isSent: ctx.hasSent(-1, 'on Sunday too'),
  }).toStrictEqual({ isCompacted: true, before: 1, wasSent: true, after: 0, isSent: false });
});

test('it keeps no block that quotes a late change when the result is forgotten as the source answers', async () => {
  const ctx = await setupTest();

  const asked = Promise.withResolvers<void>();
  const answered = Promise.withResolvers<void>();

  ctx.script({ text: 'Hello.' }, { text: 'I see.' });

  await ctx.say('Hi.');
  await ctx.settle();

  ctx.hooks.changed = { operation: 'reminders.set', text: 'Post the letter' };

  ctx.asking.next = () => {
    asked.resolve();

    return answered.promise;
  };

  const late = await ctx.tell('The reminder is set.');

  await asked.promise;

  await ctx.forget(late);

  answered.resolve();

  await ctx.settle();

  const after = await ctx.countStored('on Sunday too');

  expect({
    after,
    isSent: JSON.stringify(ctx.requests).includes('on Sunday too'),
    ends: ctx.turnEnds.map((end) => end.outcome),
  }).toStrictEqual({ after: 0, isSent: false, ends: ['finished', 'finished'] });
});
