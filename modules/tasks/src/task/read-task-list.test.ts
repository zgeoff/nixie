import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { createConversationTask } from '../conversation/create-conversation-task';
import { withdrawDefinitionTaskInTransaction } from '../definition/withdraw-definition-task-in-transaction';
import { writeStepCommit } from '../step/write-step-commit';
import { writeStepError } from '../step/write-step-error';
import { seedConversationStep } from '../test-utils/seed-conversation-step';
import { seedDefinitionTask } from '../test-utils/seed-definition-task';
import { seedEndedDefinitionRun } from '../test-utils/seed-ended-definition-run';
import { seedOpenDefinitionRun } from '../test-utils/seed-open-definition-run';
import { seedTask } from '../test-utils/seed-task';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { writeTestTaskMessage } from '../test-utils/write-test-task-message';
import { writeTestTriggerFire } from '../test-utils/write-test-trigger-fire';
import type { TaskMessaging } from '../types';
import { createSystemTask } from './create-system-task';
import { claimTask } from './projection/claim-task';
import { readTaskDirectory } from './read-task-directory';
import { readTaskList } from './read-task-list';

function setupTest() {
  return startTestTasks();
}

test('it lists the other tasks in the directory, the most recently active first', async () => {
  const ctx = await setupTest();

  await createSystemTask(ctx.context, 'planner');
  await createSystemTask(ctx.context, 'critic');
  await createSystemTask(ctx.context, 'queue-check');
  await createConversationTask(ctx.context);

  const tasks = await readTaskList(
    ctx.context,
    {
      directory: [
        {
          taskID: 'planner',
          name: 'Planner',
          brief: 'Plans the week.',
          wakeable: true,
          speaker: 'plain_task' as const,
        },
        {
          taskID: 'critic',
          name: 'Critic',
          brief: 'Checks plans.',
          wakeable: true,
          speaker: 'plain_task' as const,
        },
        {
          taskID: 'conversation',
          name: 'Conversation',
          brief: 'Talks.',
          wakeable: true,
          speaker: 'conversation' as const,
        },
      ],
    },
    { callerID: 'conversation', limit: 20 },
  );

  expect(tasks).toStrictEqual([
    {
      id: 'critic',
      name: 'Critic',
      state: 'ready',
      brief: 'Checks plans.',
      isPauseRequested: false,
      updatedSequence: expect.toBeNumber(),
      lastActivityAt: expect.toBeValidDate(),
      model: null,
      wakeable: true,
      definitionID: null,
      newestRunEnd: null,
    },
    {
      id: 'planner',
      name: 'Planner',
      state: 'ready',
      brief: 'Plans the week.',
      isPauseRequested: false,
      updatedSequence: expect.toBeNumber(),
      lastActivityAt: expect.toBeValidDate(),
      model: null,
      wakeable: true,
      definitionID: null,
      newestRunEnd: null,
    },
  ]);
});

test.each([
  ['holds only the caller', 'planner'],
  ['holds no task that exists', 'conversation'],
])('it lists no task for a directory that %s', async (_case, callerID) => {
  const ctx = await setupTest();

  await createSystemTask(ctx.context, 'critic');

  const tasks = await readTaskList(
    ctx.context,
    {
      directory: [
        {
          taskID: 'planner',
          name: 'Planner',
          brief: 'Plans the week.',
          wakeable: true,
          speaker: 'plain_task' as const,
        },
      ],
    },
    { callerID, limit: 20 },
  );

  expect(tasks).toStrictEqual([]);
});

test('it lists each task with the model it started on and the kind of the last message it sent', async () => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const messaging = {
    directory: [
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    hopLimit: 20,
  };

  const taskID = await seedTask(ctx.context, {
    starter: starter.claim,
    name: 'Second look',
    brief: 'Find the weak points in the plan.',
    options: { model: 'second-look', profile: 'router-b' },
  });

  await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  await writeTestTaskMessage(ctx.context, messaging, {
    from: taskID,
    to: 'conversation',
    kind: 'progress',
    body: 'Two beds get too little sun.',
    replyTo: null,
    wake: false,
  });

  const tasks = await readTaskList(
    ctx.context,
    {
      directory: [
        {
          taskID,
          name: 'Second look',
          brief: 'Find the weak points.',
          wakeable: true,
          speaker: 'plain_task' as const,
        },
      ],
    },
    { callerID: 'conversation', limit: 20 },
  );

  expect(tasks).toStrictEqual([
    {
      id: taskID,
      name: 'Second look',
      state: 'running',
      brief: 'Find the weak points.',
      isPauseRequested: false,
      updatedSequence: expect.toBeNumber(),
      lastActivityAt: expect.toBeValidDate(),
      model: 'second-look',
      wakeable: true,
      definitionID: null,
      newestRunEnd: null,
    },
  ]);
});

test('it shows a task that asked a question as waiting on the task it asked', async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    hopLimit: 20,
  };

  await createSystemTask(ctx.context, 'planner');
  await createConversationTask(ctx.context);
  await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  await writeTestTaskMessage(ctx.context, messaging, {
    from: 'planner',
    to: 'conversation',
    kind: 'question',
    body: 'Is Tuesday free?',
    replyTo: null,
    wake: true,
  });

  const tasks = await readTaskList(ctx.context, messaging, {
    callerID: 'conversation',
    limit: 20,
  });

  expect(tasks).toStrictEqual([
    {
      id: 'planner',
      name: 'Planner',
      state: 'running',
      brief: 'Plans the week.',
      isPauseRequested: false,
      updatedSequence: expect.toBeNumber(),
      lastActivityAt: expect.toBeValidDate(),
      model: null,
      wakeable: true,
      definitionID: null,
      newestRunEnd: null,
      waitingOn: 'conversation',
    },
  ]);
});

test.each(['question', 'request'] as const)(
  'it shows no wait for a task that sent a %s to the sweeper, which runs on its own schedule',
  async (kind) => {
    const ctx = await setupTest();

    const messaging = {
      directory: [
        {
          taskID: 'planner',
          name: 'Planner',
          brief: 'Plans the week.',
          wakeable: true,
          speaker: 'plain_task' as const,
        },
        {
          taskID: 'sweeper',
          name: 'Sweeper',
          brief: 'Saves memory.',
          wakeable: false,
          speaker: 'plain_task' as const,
        },
      ],
      hopLimit: 20,
    };

    await createSystemTask(ctx.context, 'planner');
    await createSystemTask(ctx.context, 'sweeper');
    await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

    const outcome = await writeTestTaskMessage(ctx.context, messaging, {
      from: 'planner',
      to: 'sweeper',
      kind,
      body: 'Keep the note about the allotment.',
      replyTo: null,
      wake: true,
    });

    const tasks = await readTaskList(ctx.context, messaging, {
      callerID: 'sweeper',
      limit: 20,
    });

    expect(outcome).toStrictEqual({
      status: 'sent',
      messageID: expect.toBeString(),
      hop: 1,
      woke: false,
      hold: 'next_run',
    });

    expect(tasks).toStrictEqual([
      {
        id: 'planner',
        name: 'Planner',
        state: 'running',
        brief: 'Plans the week.',
        isPauseRequested: false,
        updatedSequence: expect.toBeNumber(),
        lastActivityAt: expect.toBeValidDate(),
        model: null,
        wakeable: true,
        definitionID: null,
        newestRunEnd: null,
      },
    ]);
  },
);

test('it clears the wait when the asked task replies to the question, by its ID', async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    hopLimit: 20,
  };

  await createSystemTask(ctx.context, 'planner');
  await createConversationTask(ctx.context);

  const planner = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(planner);

  const question = await writeTestTaskMessage(ctx.context, messaging, {
    from: 'planner',
    to: 'conversation',
    kind: 'question',
    body: 'Is Tuesday free?',
    replyTo: null,
    wake: true,
  });

  invariant(question.status === 'sent');

  await writeStepCommit(ctx.context, planner, { next: 'wait', records: [], acknowledged: [] });
  await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  const reply = await writeTestTaskMessage(ctx.context, messaging, {
    from: 'conversation',
    to: 'planner',
    kind: 'reply',
    body: 'Tuesday is free.',
    replyTo: question.messageID,
    wake: true,
  });

  const tasks = await readTaskList(ctx.context, messaging, {
    callerID: 'conversation',
    limit: 20,
  });

  expect(reply).toStrictEqual({
    status: 'sent',
    messageID: expect.toBeString(),
    hop: 2,
    woke: true,
    hold: 'none',
  });

  expect(tasks).toStrictEqual([
    {
      id: 'planner',
      name: 'Planner',
      state: 'ready',
      brief: 'Plans the week.',
      isPauseRequested: false,
      updatedSequence: expect.toBeNumber(),
      lastActivityAt: expect.toBeValidDate(),
      model: null,
      wakeable: true,
      definitionID: null,
      newestRunEnd: null,
    },
  ]);
});

test('it clears the wait when the task that asked finishes', async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    hopLimit: 20,
  };

  await createSystemTask(ctx.context, 'planner');
  await createConversationTask(ctx.context);

  const planner = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(planner);

  await writeTestTaskMessage(ctx.context, messaging, {
    from: 'planner',
    to: 'conversation',
    kind: 'request',
    body: 'Ask about Tuesday.',
    replyTo: null,
    wake: true,
  });

  await writeStepCommit(ctx.context, planner, { next: 'done', records: [], acknowledged: [] });

  const tasks = await readTaskList(ctx.context, messaging, {
    callerID: 'conversation',
    limit: 20,
  });

  expect(tasks).toStrictEqual([
    {
      id: 'planner',
      name: 'Planner',
      state: 'done',
      brief: 'Plans the week.',
      isPauseRequested: false,
      updatedSequence: expect.toBeNumber(),
      lastActivityAt: expect.toBeValidDate(),
      model: null,
      wakeable: true,
      definitionID: null,
      newestRunEnd: null,
    },
  ]);
});

test('it clears the wait when the asked task stops on its errors', async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'critic',
        name: 'Critic',
        brief: 'Checks plans.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
    ],
    hopLimit: 20,
  };

  await createSystemTask(ctx.context, 'planner');
  await createSystemTask(ctx.context, 'critic');

  const planner = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(planner);

  await writeTestTaskMessage(ctx.context, messaging, {
    from: 'planner',
    to: 'critic',
    kind: 'question',
    body: 'Does this plan hold up?',
    replyTo: null,
    wake: true,
  });

  await writeStepCommit(ctx.context, planner, { next: 'wait', records: [], acknowledged: [] });

  const critic = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(critic);

  await writeStepError(ctx.context, critic, {
    error: new Error('the model refused the request'),
    maxStepErrors: 1,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const tasks = await readTaskList(ctx.context, messaging, {
    callerID: 'critic',
    limit: 20,
  });

  expect(tasks).toStrictEqual([
    {
      id: 'planner',
      name: 'Planner',
      state: 'waiting',
      brief: 'Plans the week.',
      isPauseRequested: false,
      updatedSequence: expect.toBeNumber(),
      lastActivityAt: expect.toBeValidDate(),
      model: null,
      wakeable: true,
      definitionID: null,
      newestRunEnd: null,
    },
  ]);
});

test('it lists the task of a definition in force with the name, the brief and the model of its version', async () => {
  const ctx = await setupTest();

  const empty: Pick<TaskMessaging, 'directory'> = { directory: [] };

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { name: 'Water the tomatoes', brief: 'Water the beds.', model: 'fast' },
  });

  const directory = await readTaskDirectory(ctx.context, empty);
  const tasks = await readTaskList(ctx.context, directory, { callerID: null, limit: 10 });

  expect(tasks).toStrictEqual([
    {
      id: taskID,
      name: 'Water the tomatoes',
      state: 'waiting',
      isPauseRequested: false,
      brief: 'Water the beds.',
      updatedSequence: expect.toBeNumber(),
      lastActivityAt: expect.toBeDate(),
      model: 'fast',
      wakeable: false,
      definitionID: 'water-the-tomatoes',
      newestRunEnd: null,
    },
  ]);
});

test('it shows the newest run of each job even when an older run reported', async () => {
  const ctx = await setupTest();

  const beds = await seedDefinitionTask(ctx, {
    definitionID: 'check-beds',
    definitionHash: 'beds-1',
    version: { name: 'Beds', brief: 'Count the beds.', model: 'fast' },
  });

  const soil = await seedDefinitionTask(ctx, {
    definitionID: 'check-soil',
    definitionHash: 'soil-1',
    version: { name: 'Soil', brief: 'Check the soil.', model: 'fast' },
  });

  await seedEndedDefinitionRun(ctx.context, {
    taskID: beds,
    definitionID: 'check-beds',
    definitionHash: 'beds-1',
  });

  await seedEndedDefinitionRun(ctx.context, {
    taskID: soil,
    definitionID: 'check-soil',
    definitionHash: 'soil-1',
  });

  await seedOpenDefinitionRun(ctx.context, {
    taskID: beds,
    definitionID: 'check-beds',
    definitionHash: 'beds-1',
  });

  const directory = await readTaskDirectory(ctx.context, { directory: [] });
  const tasks = await readTaskList(ctx.context, directory, { callerID: null, limit: 10 });

  expect(tasks).toStrictEqual([
    {
      id: beds,
      name: 'Beds',
      state: 'running',
      isPauseRequested: false,
      brief: 'Count the beds.',
      updatedSequence: expect.toBeNumber(),
      lastActivityAt: expect.toBeDate(),
      model: 'fast',
      wakeable: false,
      definitionID: 'check-beds',
      newestRunEnd: null,
    },
    {
      id: soil,
      name: 'Soil',
      state: 'ready',
      isPauseRequested: false,
      brief: 'Check the soil.',
      updatedSequence: expect.toBeNumber(),
      lastActivityAt: expect.toBeDate(),
      model: 'fast',
      wakeable: false,
      definitionID: 'check-soil',
      newestRunEnd: 'reported',
    },
  ]);
});

test('it lists nothing for a task out of force with no task run pending or open', async () => {
  const ctx = await setupTest();

  const empty: Pick<TaskMessaging, 'directory'> = { directory: [] };

  await seedDefinitionTask(ctx, { definitionID: 'water-the-tomatoes', definitionHash: null });

  const directory = await readTaskDirectory(ctx.context, empty);
  const result = await readTaskList(ctx.context, directory, { callerID: null, limit: 10 });

  expect(result).toStrictEqual([]);
});

test('it lists a task out of force under the name of the version its open task run pins', async () => {
  const ctx = await setupTest();

  const empty: Pick<TaskMessaging, 'directory'> = { directory: [] };

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { name: 'Water the tomatoes' },
  });

  await writeTestTriggerFire(ctx.context, taskID, { definitionHash: 'hash-1' });
  await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  await withWriteTransaction(ctx.writer, (tx) =>
    withdrawDefinitionTaskInTransaction(tx, ctx.context, 'water-the-tomatoes'),
  );

  const directory = await readTaskDirectory(ctx.context, empty);
  const tasks = await readTaskList(ctx.context, directory, { callerID: null, limit: 10 });

  expect(directory.directory).toStrictEqual([]);
  expect(tasks.map((task) => [task.id, task.name])).toStrictEqual([[taskID, 'Water the tomatoes']]);
});

test('it lists only the tasks it is asked for, and counts the limit among them', async () => {
  const ctx = await setupTest();

  const empty: Pick<TaskMessaging, 'directory'> = { directory: [] };

  const wanted = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await seedDefinitionTask(ctx, { definitionID: 'prune-the-roses', definitionHash: 'hash-2' });

  const directory = await readTaskDirectory(ctx.context, empty);

  const tasks = await readTaskList(ctx.context, directory, {
    callerID: null,
    limit: 1,
    taskIDs: [wanted],
  });

  expect(tasks.map((task) => task.id)).toStrictEqual([wanted]);
});

test('it names a task out of force by its open task run over a profile that the directory holds', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { name: 'Water the tomatoes' },
  });

  await seedOpenDefinitionRun(ctx.context, {
    taskID,
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await withWriteTransaction(ctx.writer, (tx) =>
    withdrawDefinitionTaskInTransaction(tx, ctx.context, 'water-the-tomatoes'),
  );

  const tasks = await readTaskList(
    ctx.context,
    {
      directory: [
        {
          taskID,
          name: 'An older name',
          brief: 'An older brief.',
          wakeable: false,
          speaker: 'plain_task',
        },
      ],
    },
    { callerID: null, limit: 10 },
  );

  expect(tasks.map((task) => task.name)).toStrictEqual(['Water the tomatoes']);
});

test('it lists a task out of force under the name of the version its pending task run pins', async () => {
  const ctx = await setupTest();

  const empty: Pick<TaskMessaging, 'directory'> = { directory: [] };

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { name: 'Water the tomatoes' },
  });

  await writeTestTriggerFire(ctx.context, taskID, { definitionHash: 'hash-1' });

  await withWriteTransaction(ctx.writer, (tx) =>
    withdrawDefinitionTaskInTransaction(tx, ctx.context, 'water-the-tomatoes'),
  );

  const directory = await readTaskDirectory(ctx.context, empty);
  const tasks = await readTaskList(ctx.context, directory, { callerID: null, limit: 10 });

  expect(directory.directory).toStrictEqual([]);
  expect(tasks.map((task) => [task.id, task.name])).toStrictEqual([[taskID, 'Water the tomatoes']]);
});
