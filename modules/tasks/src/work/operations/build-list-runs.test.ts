import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import { createTasks } from '../create-tasks.ts';
import { buildMockTasksOptions } from '../test-utils/build-mock-tasks-options.ts';

function setupTest() {
  return startTestDistribution((given) => {
    const options = buildMockTasksOptions({
      threadID: given.threadID,
      isOwner: (actor) => actor.id === given.owner.id,
    });

    const tasks = createTasks(options);

    // The three ways to send a message share a tool name and cannot share one capability.
    const operations = tasks.feature.operations;

    return {
      features: [
        {
          ...tasks.feature,
          operations: {
            'tasks.create': operations['tasks.create'],
            'tasks.stop': operations['tasks.stop'],
            'tasks.runs': operations['tasks.runs'],
          },
        },
      ],
    };
  });
}

test('it lists each past run once across its pages', async () => {
  const ctx = await setupTest();

  const names = Array.from({ length: 52 }, (_, index) => `Bed ${index}`);

  // With no model selected, each run waits until the user stops it.
  const batchSize = 10;

  for (let index = 0; index < names.length; index += batchSize) {
    const batch = names.slice(index, index + batchSize);

    const tasks = await Promise.all(
      batch.map((name) =>
        ctx.owner.act('tasks.create', { name, brief: 'Dig it.', report: 'none' }),
      ),
    );

    await Promise.all(tasks.map((task) => ctx.owner.act('tasks.stop', { taskID: task.taskID })));
  }

  const first = await ctx.owner.act('tasks.runs', {});
  const second = await ctx.owner.act('tasks.runs', { cursor: first.cursor ?? '' });

  const listed = [...first.runs, ...second.runs].map((run) => run.name);

  expect({
    sizes: [first.runs.length, second.runs.length],
    end: second.cursor,
    listed: listed.toSorted(),
  }).toStrictEqual({ sizes: [50, 2], end: null, listed: names.toSorted() });
});
