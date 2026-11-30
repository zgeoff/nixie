import { expect, test } from 'bun:test';
import { pauseNixieInTransaction } from '@heynixie/log/pause';
import { withWriteTransaction } from '@heynixie/log/records';
import { buildLogSeeder } from '@heynixie/log/test-utils';
import { writeStepCommit } from '../step/write-step-commit';
import { writeStepError } from '../step/write-step-error';
import { claimTask } from '../task/projection/claim-task';
import { writeTaskControl } from '../task/write-task-control';
import { seedDefinitionTask } from '../test-utils/seed-definition-task';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { writeTestTriggerFire } from '../test-utils/write-test-trigger-fire';
import { readDefinitionTaskInTransaction } from './read-definition-task-in-transaction';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    ...tasks,
    readAnswer: (definitionID: string) =>
      withWriteTransaction(tasks.writer, (tx) => readDefinitionTaskInTransaction(tx, definitionID)),
    claim: () => claimTask(tasks.context, { holder: 'runner-a', leaseMs: 60_000 }),
  };
}

test('it answers null for a definition with no task', async () => {
  const ctx = await setupTest();
  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toBeNull();
});

test('it answers take for a waiting task', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toStrictEqual({ taskID, fire: 'take' });
});

test('it answers still_running with one fire unread', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await writeTestTriggerFire(ctx.context, taskID, { definitionHash: 'hash-1' });

  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toStrictEqual({
    taskID,
    fire: 'still_running',
  });
});

test('it answers still_running while a task run is active', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await writeTestTriggerFire(ctx.context, taskID, { definitionHash: 'hash-1' });

  await ctx.claim();

  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toStrictEqual({
    taskID,
    fire: 'still_running',
  });
});

test('it answers take for an idle task run that waits for nothing', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    policy: { wakeable: true },
  });

  const fire = await writeTestTriggerFire(ctx.context, taskID, { definitionHash: 'hash-1' });
  const claim = await ctx.claim();

  if (claim === null) {
    throw new Error('the fire is claimable');
  }

  await writeStepCommit(ctx.context, claim, { next: 'wait', records: [], acknowledged: [fire] });

  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toStrictEqual({ taskID, fire: 'take' });
});

test('it answers held for a stopped task', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await writeTaskControl(ctx.context, { taskID, control: 'stop' });

  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toStrictEqual({ taskID, fire: 'held' });
});

test('it answers held for a paused task', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await writeTaskControl(ctx.context, { taskID, control: 'pause' });

  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toStrictEqual({ taskID, fire: 'held' });
});

test('it answers held for a task that failed while its pause waited on the step', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await writeTestTriggerFire(ctx.context, taskID, { definitionHash: 'hash-1' });

  const claim = await ctx.claim();

  if (claim === null) {
    throw new Error('the fire is claimable');
  }

  await writeTaskControl(ctx.context, { taskID, control: 'pause' });

  await writeStepError(ctx.context, claim, {
    maxStepErrors: 1,
    retryDelayMs: 1000,
    maxRetryDelayMs: 1000,
    error: new Error('the step broke'),
  });

  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toStrictEqual({ taskID, fire: 'held' });
});

test('it answers revive for a failed task once a restart and a later failure follow a waiting pause', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await writeTestTriggerFire(ctx.context, taskID, { definitionHash: 'hash-1' });

  const first = await ctx.claim();

  if (first === null) {
    throw new Error('the fire is claimable');
  }

  await writeTaskControl(ctx.context, { taskID, control: 'pause' });

  await writeStepError(ctx.context, first, {
    maxStepErrors: 1,
    retryDelayMs: 1000,
    maxRetryDelayMs: 1000,
    error: new Error('the step broke'),
  });

  await writeTaskControl(ctx.context, { taskID, control: 'restart' });

  const second = await ctx.claim();

  if (second === null) {
    throw new Error('the restart is claimable');
  }

  await writeStepError(ctx.context, second, {
    maxStepErrors: 1,
    retryDelayMs: 1000,
    maxRetryDelayMs: 1000,
    error: new Error('the step broke again'),
  });

  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toStrictEqual({ taskID, fire: 'revive' });
});

test('it answers revive for a failed task', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await writeTestTriggerFire(ctx.context, taskID, { definitionHash: 'hash-1' });

  const claim = await ctx.claim();

  if (claim === null) {
    throw new Error('the fire is claimable');
  }

  await writeStepError(ctx.context, claim, {
    maxStepErrors: 1,
    retryDelayMs: 1000,
    maxRetryDelayMs: 1000,
    error: new Error('the step broke'),
  });

  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toStrictEqual({ taskID, fire: 'revive' });
});

test('it answers wait while nixie is paused, and held for a stopped task whatever the pause', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await withWriteTransaction(ctx.writer, (tx) =>
    pauseNixieInTransaction(tx, ctx.context.log, {
      cause: 'owner',
      recoveryID: null,
      by: 'session-a',
      definitions: ctx.context.definitions(),
    }),
  );

  const paused = await ctx.readAnswer('water-the-tomatoes');

  await writeTaskControl(ctx.context, { taskID, control: 'stop' });

  const stopped = await ctx.readAnswer('water-the-tomatoes');

  expect([paused, stopped]).toStrictEqual([
    { taskID, fire: 'wait' },
    { taskID, fire: 'held' },
  ]);
});

test('it answers wait while the spending stop stands', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await buildLogSeeder(ctx.context).spendStop();

  const result = await ctx.readAnswer('water-the-tomatoes');

  expect(result).toStrictEqual({ taskID, fire: 'wait' });
});
