import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { TASK_KINDS } from '../constants.ts';
import { createTasks } from '../create-tasks.ts';
import { buildMockTasksOptions } from '../test-utils/build-mock-tasks-options.ts';

async function setupTest() {
  const current: { feature?: ReturnType<typeof createTasks>['feature'] } = {};

  const ctx = await startTestDistribution((given) => {
    const options = buildMockTasksOptions({
      threadID: given.threadID,
      isOwner: (actor) => actor.id === given.owner.id,
    });

    const tasks = createTasks(options);

    // The three ways to send a message share a tool name and cannot share one capability.
    const operations = tasks.feature.operations;

    current.feature = tasks.feature;

    return {
      features: [
        {
          ...tasks.feature,
          operations: {
            'tasks.create': operations['tasks.create'],
            'tasks.runs': operations['tasks.runs'],
          },
        },
      ],
    };
  });

  invariant(current.feature, 'the task feature started');

  return Object.assign(ctx, { feature: current.feature });
}

test('it lists each past run once across its pages', async () => {
  const ctx = await setupTest();

  const created = await ctx.owner.act('tasks.create', {
    name: 'Beds',
    brief: 'Dig beds.',
    ongoing: true,
  });

  // Fill two pages of history without starting a worker for every run.
  const ids = await ctx.kernel.write(ctx.feature, async (tx) => {
    const runs: string[] = [];

    for (let index = 0; index < 52; index += 1) {
      const subject = tx.newSubject('tasks.run');

      await tx.append({
        kind: TASK_KINDS.runOpened,
        subject,
        clear: { taskID: created.taskID, threadID: 'beds', startedBy: null },
      });

      await tx.append({ kind: TASK_KINDS.runEnded, subject, clear: { outcome: 'done' } });

      runs.push(subject.id);
    }

    return runs;
  });

  const first = await ctx.owner.act('tasks.runs', {});
  const second = await ctx.owner.act('tasks.runs', { cursor: first.cursor ?? '' });

  const listed: string[] = [...first.runs, ...second.runs].map((run) => run.runID);

  expect({
    sizes: [first.runs.length, second.runs.length],
    end: second.cursor,
    listed,
  }).toStrictEqual({ sizes: [50, 2], end: null, listed: ids.toReversed() });
});
