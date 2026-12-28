import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { createTasks } from '../create-tasks.ts';
import { buildMockTasksOptions } from '../test-utils/build-mock-tasks-options.ts';

async function setupTest() {
  const distribution = await startTestDistribution((given) => {
    const tasks = createTasks(
      buildMockTasksOptions({
        threadID: given.threadID,
        isOwner: (actor) => actor.id === given.owner.id,
      }),
    );

    // The helper gives its one thread every operation, and these share the tool name of tasks.send.
    const {
      'tasks.post': _post,
      'tasks.message': _message,
      ...operations
    } = tasks.feature.operations;

    return { features: [{ ...tasks.feature, operations }] as const };
  });

  // A task's message waits for the user, so its run says its progress and waits.
  distribution.hold('tasks.send');

  await distribution.owner.act('tasks.create', { name: 'Fares', brief: 'Compare the fares.' });

  return Object.assign(distribution, {
    // A reply's call that messages the conversation, and one that ends the turn silently.
    send: (text: string) => ({
      name: 'tasks_message',
      input: { to: 'conversation', text, wake: false },
    }),
    silent: { name: 'turn_end_silently', input: {} },

    approveCard: async () => {
      const [card] = await distribution.readOpenCards();

      invariant(card !== undefined, 'the run waits for a card');

      await distribution.answerCard(card, { choice: 'approve' });
    },

    // Each run as its page lists it, and whether the conversation read the progress as a report.
    readOutcome: async () => {
      const listed = await distribution.owner.act('tasks.runs', {});
      const messages = await distribution.readMessages();

      const told = JSON.stringify(messages);

      return {
        runs: listed.runs.map((run) => ({ outcome: run.outcome, report: run.report })),
        isFinishedTold: told.includes('finished and said nothing'),
        isProgressTold: told.includes('Still looking.'),
      };
    },
  });
}

test('it tells only that a run finished when its last turn ends silently after progress', async () => {
  const ctx = await setupTest();

  await ctx.model.reply(
    { toolUses: [ctx.send('The fares are hard to find.')] },
    { text: 'Still looking.' },
    { toolUses: [ctx.silent] },
    { toolUses: [ctx.silent] },
  );

  await ctx.approveCard();

  const outcome = await ctx.readOutcome();

  expect(outcome).toStrictEqual({
    runs: [{ outcome: 'done', report: null }],
    isFinishedTold: true,
    isProgressTold: false,
  });
});

// The silent turn leaves the run open, so what it set aside must stay aside for later turns.
test('it never reports the progress from before a silent turn, also once a later turn says nothing', async () => {
  const ctx = await setupTest();

  await ctx.model.reply(
    { toolUses: [ctx.send('The fares are hard to find.'), ctx.send('Still hard to find.')] },
    { text: 'Still looking.' },
    { toolUses: [ctx.silent] },
    { text: '' },
    { toolUses: [ctx.silent] },
  );

  await ctx.approveCard();
  await ctx.approveCard();

  const outcome = await ctx.readOutcome();

  expect(outcome).toStrictEqual({
    runs: [{ outcome: 'done', report: null }],
    isFinishedTold: true,
    isProgressTold: false,
  });
});
