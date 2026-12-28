import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startThreadHost } from '../test-utils/start-thread-host.ts';

async function setupTest() {
  const ctx = await startThreadHost();

  return {
    ...ctx,

    // Starts as many checks as run at once, and keeps each in its first request. You start each one, so
    // the last takes the slot kept for your messages.
    fillSlots: async () => {
      const held = ['One.', 'Two.', 'Three.', 'Four.', 'Five.'].map((text) => ({
        text,
        request: ctx.scriptHeld({ text }),
      }));

      for (const each of held) {
        await ctx.createThread(`Count to ${each.text}`);
      }

      await Promise.all(held.map((each) => each.request.entered));

      return {
        release: () => {
          for (const each of held) {
            each.request.release();
          }
        },
      };
    },
    readStates: async () => {
      const threads = await ctx.readThreads();

      return Object.fromEntries(threads.map((thread) => [thread.subject, thread.state]));
    },
  };
}

test('it says a check waits, and is not at work, until it has a turn of its own', async () => {
  const ctx = await setupTest();
  const slots = await ctx.fillSlots();

  ctx.scriptCheck({ text: 'Six.' });

  const sixth = await ctx.createThread('Count to six.');

  await ctx.settle();

  const queued = await ctx.readStates();
  const page = await ctx.readThread(sixth.threadID);

  slots.release();

  await ctx.settle();

  const done = await ctx.readStates();

  expect({ queued, page: page.state, done }).toStrictEqual({
    queued: {
      'Count to One.': 'active',
      'Count to Two.': 'active',
      'Count to Three.': 'active',
      'Count to Four.': 'active',
      'Count to Five.': 'active',
      'Count to six.': 'waiting',
    },
    page: 'waiting',
    done: {
      'Count to One.': 'finished',
      'Count to Two.': 'finished',
      'Count to Three.': 'finished',
      'Count to Four.': 'finished',
      'Count to Five.': 'finished',
      'Count to six.': 'finished',
    },
  });
});

test('it says a message to a finished check waits until its turn begins', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Twelve.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();

  const slots = await ctx.fillSlots();

  await ctx.send(created.threadID, 'And the plums?');
  await ctx.settle();

  const queued = await ctx.readThread(created.threadID);

  ctx.scriptChat({ text: 'Nine.' });
  slots.release();

  await ctx.settle();

  const done = await ctx.readThread(created.threadID);

  expect({ queued: queued.state, done: done.state }).toStrictEqual({
    queued: 'waiting',
    done: 'finished',
  });
});

test('it says an approved check waits while every slot is taken', async () => {
  const ctx = await setupTest();

  ctx.asking.add('yard.mail');

  ctx.scriptCheck(
    { toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }] },
    { text: 'I asked to post it.' },
  );

  const posting = await ctx.createThread('Post the seed list.');

  await ctx.settle();

  const slots = await ctx.fillSlots();
  const [card] = await ctx.readQuestions();

  invariant(card?.description.kind === 'drawn', 'the letter asked for approval');

  await ctx.you().act('kernel.answer', {
    questionID: card.id,
    choice: 'approve',
    seenDescriptionVersion: card.description.version,
  });

  await ctx.jobs.get('Sam').begun.promise;

  ctx.jobs.get('Sam').finish.resolve();

  await ctx.settle();

  const queued = await ctx.readThread(posting.threadID);

  ctx.scriptCheck({ text: 'Posted.' });
  slots.release();

  await ctx.settle();

  const done = await ctx.readThread(posting.threadID);

  expect({ queued: queued.state, done: done.state }).toStrictEqual({
    queued: 'waiting',
    done: 'finished',
  });
});
