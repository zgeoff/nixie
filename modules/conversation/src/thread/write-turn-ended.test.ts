import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startThreadHost } from '../test-utils/start-thread-host.ts';

function setupTest() {
  return startThreadHost();
}

test('it keeps a check open while its card waits for you, and returns once it is done', async () => {
  const ctx = await setupTest();

  ctx.asking.add('yard.mail');

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Mail Sam the list.' } }] },
    { text: 'I am on it.' },
    { text: 'Sam has the list.' },
  );

  ctx.scriptCheck(
    { toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }] },
    { text: 'I asked you.' },
    { text: 'It is sent.' },
  );

  await ctx.post('Get the seed list to Sam.');
  await ctx.settle();

  const [held] = await ctx.readThreads();

  const whileHeld = { state: held?.state, main: await ctx.readTexts() };

  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn', 'the check asked for approval');

  await ctx.you().act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  await ctx.jobs.get('Sam').begun.promise;

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();

  const [ended] = await ctx.readThreads();

  expect({
    whileHeld,
    state: ended?.state,
    main: await ctx.readTexts(),
    posted: ctx.jobs.posted,
  }).toStrictEqual({
    whileHeld: { state: 'waiting', main: ['Get the seed list to Sam.', 'I am on it.'] },
    state: 'finished',
    main: ['Get the seed list to Sam.', 'I am on it.', 'Sam has the list.'],
    posted: ['Sam'],
  });
});

test('it goes on with a check that a restart cut off, and returns its result once', async () => {
  const ctx = await setupTest();

  const entered = Promise.withResolvers<void>();

  // Never released, so only the restart can cut the answer off.
  const held = Promise.withResolvers<void>();

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Count the pears.' } }] },
    { text: 'I am on it.' },
    { text: 'There are 12 pears.' },
  );

  ctx.scriptCheck(
    {
      text: 'Counting.',
      gate: held.promise,
      when: () => {
        entered.resolve();

        return true;
      },
    },
    { text: 'Twelve pears.' },
  );

  await ctx.post('How many pears are there?');

  await entered.promise;

  await ctx.restart();
  await ctx.settle();

  const [thread] = await ctx.readThreads();

  expect({
    state: thread?.state,
    main: await ctx.readTexts(),
  }).toStrictEqual({
    state: 'finished',
    main: ['How many pears are there?', 'I am on it.', 'There are 12 pears.'],
  });
});

test('it does what you approve after a restart once, and returns one result', async () => {
  const ctx = await setupTest();

  ctx.asking.add('yard.mail');

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Mail Sam the list.' } }] },
    { text: 'I am on it.' },
    { text: 'Sam has the list.' },
  );

  ctx.scriptCheck(
    { toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }] },
    { text: 'I asked you.' },
    { text: 'It is sent.' },
  );

  await ctx.post('Get the seed list to Sam.');
  await ctx.settle();
  await ctx.restart();
  await ctx.settle();

  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn', 'the check asked for approval');

  await ctx.you().act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  await ctx.jobs.get('Sam').begun.promise;

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();

  const [ended] = await ctx.readThreads();

  expect({
    state: ended?.state,
    main: await ctx.readTexts(),
    posted: ctx.jobs.posted,
  }).toStrictEqual({
    state: 'finished',
    main: ['Get the seed list to Sam.', 'I am on it.', 'Sam has the list.'],
    posted: ['Sam'],
  });
});

test('it fails a check whose model turn fails, and tells the agent that asked', async () => {
  const ctx = await setupTest();

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Count the pears.' } }] },
    { text: 'I am on it.' },
    { text: 'I could not count them.' },
  );

  ctx.scriptCheck({ fail: { error: 'invalid_request', detail: 'the request is malformed' } });

  await ctx.post('How many pears are there?');
  await ctx.settle();

  const [thread] = await ctx.readThreads();

  expect({
    state: thread?.state,
    main: await ctx.readTexts(),
  }).toStrictEqual({
    state: 'failed',
    main: ['How many pears are there?', 'I am on it.', 'I could not count them.'],
  });
});
