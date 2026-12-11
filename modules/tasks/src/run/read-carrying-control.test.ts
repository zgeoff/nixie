import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { writeStepCommit } from '../step/write-step-commit';
import { writeTaskLimitRaise } from '../task/limit/write-task-limit-raise';
import { claimTask } from '../task/projection/claim-task';
import { seedDefinitionTask } from '../test-utils/seed-definition-task';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { writeTestTriggerFire } from '../test-utils/write-test-trigger-fire';
import { readCarryingControl } from './read-carrying-control';
import { readRunRows } from './read-run-rows';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    ...tasks,
    enableDefinition: () =>
      seedDefinitionTask(tasks, {
        definitionID: 'water-the-tomatoes',
        definitionHash: 'hash-1',
        version: { name: 'Water the tomatoes', brief: 'Water the tomatoes at dawn.' },
      }),
    writeFire: (taskID: string) =>
      writeTestTriggerFire(tasks.context, taskID, {
        definitionHash: 'hash-1',
        dedupeKey: 'fire-1',
      }),
    claimTask: (taskID: string) =>
      claimTask(tasks.context, { holder: 'runner-a', leaseMs: 60_000, taskID }),
    readNewestRun: async (taskID: string) => {
      const runs = await readRunRows(tasks.writer.db, taskID);

      return runs.at(-1) ?? null;
    },
  };
}

test.each([
  {
    name: 'continues it when the caller carries a report',
    isReportCarried: true,
    expected: 'raise',
  },
  { name: 'leaves it ended when the caller carries none', isReportCarried: false, expected: null },
])(
  'it $name, for a task run that reported in the step that reached its limit and was raised',
  async (row) => {
    const ctx = await setupTest();
    const taskID = await ctx.enableDefinition();

    await ctx.writeFire(taskID);

    const claim = await ctx.claimTask(taskID);

    invariant(claim, 'the fire is ready to claim');

    await writeStepCommit(ctx.context, claim, {
      next: 'wait',
      records: [],
      acknowledged: [],
      run: {
        activity: 'worked',
        report: { summary: 'The tomatoes are watered.' },
        limit: { meter: 'turns', used: 40, limit: 40 },
      },
    });

    await writeTaskLimitRaise(ctx.context, { taskID, limits: { turns: 50 } });

    const control = await readCarryingControl(ctx.writer.db, {
      taskID,
      newest: await ctx.readNewestRun(taskID),
      isReportCarried: row.isReportCarried,
    });

    expect(control?.kind ?? null).toBe(row.expected);
  },
);
