import { expect, test } from 'bun:test';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it adds a reflection under the model and the date of the thread that writes it', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  ctx.clock.advance(9000);

  await ctx.actAs('plan', 'moments.reflect', {
    momentID: kept.momentID,
    version: 1,
    text: 'The order matters.',
  });

  const page = await ctx.read(kept.momentID);

  expect(page.reflections).toStrictEqual([
    {
      reflectionID: expect.any(String),
      model: 'brook-small',
      text: 'The order matters.',
      atMs: 9000,
    },
  ]);
});

test('it lets a model rewrite its own reflection, and refuses one that another model wrote', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  const target = { momentID: kept.momentID };

  await ctx.actAs('home', 'moments.reflect', { ...target, version: 1, text: 'It was dry.' });

  const before = await ctx.read(kept.momentID);

  const reflectionID = before.reflections[0]?.reflectionID;

  const byOther = await ctx.actAs('plan', 'moments.reflect', {
    ...target,
    version: 2,
    reflectionID,
    text: 'It was wet.',
  });

  await ctx.actAs('home', 'moments.reflect', {
    ...target,
    version: 2,
    reflectionID,
    text: 'It was very dry.',
  });

  const after = await ctx.read(kept.momentID);

  expect(byOther).toMatchObject({ kind: 'refused', refusal: { kind: 'not-your-reflection' } });
  expect(after.reflections).toMatchObject([{ reflectionID, text: 'It was very dry.' }]);
});

test('it refuses a rewrite of a reflection that is not there, and one with the same words', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  const target = { momentID: kept.momentID, text: 'It was dry.' };

  await ctx.actAs('home', 'moments.reflect', { ...target, version: 1 });

  const page = await ctx.read(kept.momentID);

  const rewrite = { ...target, version: 2 };

  const results = [
    await ctx.actAs('home', 'moments.reflect', { ...rewrite, reflectionID: 'none' }),
    await ctx.actAs('home', 'moments.reflect', {
      ...rewrite,
      reflectionID: page.reflections[0]?.reflectionID,
    }),
  ];

  expect(results).toMatchObject([
    { kind: 'refused', refusal: { kind: 'no-such-reflection' } },
    { kind: 'refused', refusal: { kind: 'unchanged' } },
  ]);
});

test('it refuses a reflection from a thread that no model runs', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  ctx.forgetModel('home');

  const reflected = await ctx.actAs('home', 'moments.reflect', {
    momentID: kept.momentID,
    version: 1,
    text: 'It was dry.',
  });

  expect(reflected).toMatchObject({ kind: 'refused', refusal: { kind: 'no-model' } });
});

test('it finds a moment by the words of a reflection until you remove the reflection', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  const target = { momentID: kept.momentID };

  await ctx.actAs('home', 'moments.reflect', { ...target, version: 1, text: 'Drought ruled.' });

  const before = await ctx.you('moments.find', { query: 'drought' });
  const page = await ctx.read(kept.momentID);

  const removed = await ctx.you('moments.remove-reflection', {
    ...target,
    version: 2,
    reflectionID: page.reflections[0]?.reflectionID,
  });

  const after = await ctx.you('moments.find', { query: 'drought' });

  expect([before, removed, after]).toMatchObject([
    { value: { moments: [{ momentID: kept.momentID, reflectionCount: 1 }] } },
    { value: { version: 3 } },
    { value: { moments: [] } },
  ]);
});

test('it shows the words of the reflection on the card that asks whether to remove it', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message, { title: 'The dry bed' });

  const target = { momentID: kept.momentID };

  await ctx.actAs('home', 'moments.reflect', { ...target, version: 1, text: 'Drought ruled.' });

  const page = await ctx.read(kept.momentID);

  await ctx.holdForUser('you', 'moments.remove-reflection', {
    ...target,
    version: 2,
    reflectionID: page.reflections[0]?.reflectionID,
  });

  const open = await ctx.readOpenQuestions();

  expect(open).toMatchObject([
    {
      description: {
        value: {
          sentence: 'Remove a reflection from the moment “The dry bed”',
          fields: [{ label: 'Reflection', value: 'Drought ruled.' }],
        },
      },
    },
  ]);
});

test('it refuses to remove a reflection that is not there', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  const removed = await ctx.you('moments.remove-reflection', {
    momentID: kept.momentID,
    version: 1,
    reflectionID: 'none',
  });

  expect(removed).toMatchObject({ kind: 'refused', refusal: { kind: 'no-such-reflection' } });
});

test('it credits the model that the thread has once you approve, when another took it over meanwhile', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  const actionID = await ctx.holdForUser('home', 'moments.reflect', {
    momentID: kept.momentID,
    version: 1,
    text: 'It was dry.',
  });

  ctx.changeModel('home', 'creek-large');

  await ctx.approve(actionID);

  const page = await ctx.read(kept.momentID);

  expect(page.reflections).toMatchObject([{ model: 'creek-large', text: 'It was dry.' }]);
});
