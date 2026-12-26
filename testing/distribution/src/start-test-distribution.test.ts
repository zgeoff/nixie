import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestDistribution } from './start-test-distribution.ts';
import { buildGarden } from './test-utils/build-garden.ts';

test('it keeps a message and waits while no reply was queued', async () => {
  const ctx = await startTestDistribution(buildGarden);

  await ctx.owner.act('garden.note', { words: 'The beans are up' });
  await ctx.advanceTo(3_600_000);

  const messages = await ctx.readMessages();

  expect(messages).toMatchObject([{ state: 'present', value: { words: 'The beans are up' } }]);
});

test('it runs a tool call of a model turn once a reply is queued', async () => {
  const ctx = await startTestDistribution(buildGarden);

  await ctx.owner.act('garden.note', { words: 'Water the beans' });

  await ctx.model.reply(
    { toolUses: [{ name: 'garden_water', input: { bed: 'beans' } }] },
    { text: 'Done.' },
  );

  const watered = await ctx.owner.act('garden.watered', {});

  expect(watered).toStrictEqual(['beans']);
});

test('it gives the value of an act, and any outcome of an attempt', async () => {
  const ctx = await startTestDistribution(buildGarden);
  const value = await ctx.assistant.act('garden.water', { bed: 'peas' });
  const outcome = await ctx.assistant.attempt('garden.water', { bed: '' });

  expect({ value, kind: outcome.kind }).toStrictEqual({ value: 'peas', kind: 'invalid' });
});

test('it holds an operation on a card, which the user answers', async () => {
  const ctx = await startTestDistribution(buildGarden);

  ctx.hold('garden.water');

  await ctx.assistant.attempt('garden.water', { bed: 'peas' });

  const [card] = await ctx.readOpenCards();

  invariant(card, 'a card opened');

  await ctx.answerCard(card, { choice: 'approve' });

  const watered = await ctx.owner.act('garden.watered', {});
  const after = await ctx.readOpenCards();

  expect({ card, watered, after }).toStrictEqual({
    card: {
      operation: 'garden.water',
      expiresAtMs: null,
      description: { sentence: 'Water the peas bed', fields: [] },
    },
    watered: ['peas'],
    after: [],
  });
});

test.each(['restart', 'crash'] as const)(
  'it keeps the messages and the store through a %s, on fresh parts',
  async (how) => {
    const ctx = await startTestDistribution(buildGarden, { startsAt: '2031-03-03T09:00:00Z' });

    await ctx.owner.act('garden.note', { words: 'The beans are up' });
    await ctx.owner.act('garden.water', { bed: 'beans' });

    const before = ctx.kernel;

    await ctx[how]();

    const watered = await ctx.owner.act('garden.watered', {});
    const messages = await ctx.readMessages();

    expect({
      isNewHost: ctx.kernel !== before,
      now: ctx.kernel.clock.now(),
      watered,
      messages: messages.length,
    }).toStrictEqual({
      isNewHost: true,
      now: Date.parse('2031-03-03T09:00:00Z'),
      watered: ['beans'],
      messages: 1,
    });
  },
);

test('it fails a test whose model is asked for more replies than were queued', async () => {
  const ctx = await startTestDistribution(buildGarden);

  await ctx.owner.act('garden.note', { words: 'Water the beans' });

  const replied = ctx.model.reply({
    toolUses: [{ name: 'garden_water', input: { bed: 'beans' } }],
  });

  await expect(replied).rejects.toThrow('queue one with model.reply');
});
