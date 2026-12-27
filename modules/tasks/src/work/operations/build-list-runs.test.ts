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

    // A small page crosses into the next one with a few runs.
    const runsPerPage = 3;
    const tasks = createTasks({ ...options, runsPerPage });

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

  // The setup gives a page 3 runs, so 5 runs fill one page and start the next.
  for (const index of [0, 1, 2, 3, 4]) {
    const task = await ctx.owner.act('tasks.create', {
      name: `Bed ${index}`,
      brief: 'Dig it.',
      report: 'none',
    });

    // With no model selected, each run waits until the user stops it.
    await ctx.owner.act('tasks.stop', { taskID: task.taskID });
  }

  const first = await ctx.owner.act('tasks.runs', {});
  const second = await ctx.owner.act('tasks.runs', { cursor: first.cursor ?? '' });

  const stopped = {
    runID: expect.any(String),
    taskID: expect.any(String),
    threadID: expect.any(String),
    outcome: 'stopped' as const,
    failure: null,
    turns: 0,
    dollars: 0,
    unpriced: 0,
    report: null,
    isReportCut: false,

    // The test's clock stands at its start.
    openedAtMs: 0,
    endedAtMs: 0,
    startedBy: null,
  };

  expect([first, second]).toStrictEqual([
    {
      runs: [
        { ...stopped, name: 'Bed 4' },
        { ...stopped, name: 'Bed 3' },
        { ...stopped, name: 'Bed 2' },
      ],
      passed: [],
      cursor: expect.any(String),
    },
    {
      runs: [
        { ...stopped, name: 'Bed 1' },
        { ...stopped, name: 'Bed 0' },
      ],
      passed: [],
      cursor: null,
    },
  ]);
});

test.each([
  { options: {}, says: 'newest first, 50 at a time,' },
  { options: { runsPerPage: 3 }, says: 'newest first, 3 at a time,' },
])('it tells the model the page size of past runs with $options', (row) => {
  const tasks = createTasks(buildMockTasksOptions(row.options));

  expect(tasks.feature.operations['tasks.runs'].description).toInclude(row.says);
});

test.each([0, -1, 1.5, 1e20])('it refuses a page of %p past runs', (runsPerPage) => {
  expect(() => createTasks(buildMockTasksOptions({ runsPerPage }))).toThrowWithMessage(
    Error,
    /a page of past runs holds at least one run/u,
  );
});
