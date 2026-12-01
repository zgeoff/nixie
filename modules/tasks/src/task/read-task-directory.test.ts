import { expect, test } from 'bun:test';
import { readRecords, writeRecords } from '@heynixie/log/records';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import { toolCalledCodec, toolResultCodec } from '@heynixie/tools/records';
import invariant from 'tiny-invariant';
import { seedConversationStep } from '../test-utils/seed-conversation-step';
import { seedDefinitionTask } from '../test-utils/seed-definition-task';
import { seedTask } from '../test-utils/seed-task';
import { startTestTasks } from '../test-utils/start-test-tasks';
import type { TaskMessaging, TaskProfile } from '../types';
import { taskCreatedCodec } from './codec/task-created-codec';
import { createSystemTask } from './create-system-task';
import { readStartedTaskIDs } from './read-started-task-ids';
import { readTaskDirectory } from './read-task-directory';

function setupTest() {
  return startTestTasks();
}

test('it adds each started task to the directory, with the name and the brief a task of the release before holds in its creation', async () => {
  const ctx = await setupTest();

  await createSystemTask(ctx.context, 'sweeper');

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.created',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'k3x9m2p7qa',
      payload: {
        taskID: 'k3x9m2p7qa',
        isConversation: false,
        state: 'ready',
        startedBy: 'conversation',
      },
      erasable: { name: 'Garden plan', brief: 'Plan the beds.' },
    },
  ]);

  const messaging: TaskMessaging = {
    unlisted: [],
    hopLimit: 20,
    ownerName: 'the owner',
    agentName: null,
    directory: [
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
  };

  const directory = await readTaskDirectory(ctx.context, messaging);

  expect(directory).toStrictEqual({
    unlisted: [],
    hopLimit: 20,
    ownerName: 'the owner',
    agentName: null,
    directory: [
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation',
      },
      {
        taskID: 'k3x9m2p7qa',
        name: 'Garden plan',
        brief: 'Plan the beds.',
        wakeable: true,
        speaker: 'plain_task',
      },
    ],
  });
});

test.each([
  ['default', 'persona_task'],
  ['none', 'plain_task'],
] as const)(
  'it gives a task started with the persona %s the speaker %s, and its brief from the brief record',
  async (persona, speaker) => {
    const ctx = await setupTest();
    const starter = await seedConversationStep(ctx.context);

    const taskID = await seedTask(ctx.context, {
      starter: starter.claim,
      name: 'Tide tables',
      brief: 'Find the high tides for Saturday.',
      options: { persona },
    });

    const directory = await readTaskDirectory<Pick<TaskMessaging, 'directory'>>(ctx.context, {
      directory: [],
    });

    expect(directory.directory).toStrictEqual([
      {
        taskID,
        name: 'Tide tables',
        brief: 'Find the high tides for Saturday.',
        wakeable: true,
        speaker,
      },
    ]);
  },
);

test('it names a started task by its ID once its name is forgotten', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.created',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'k3x9m2p7qa',
      payload: {
        taskID: 'k3x9m2p7qa',
        isConversation: false,
        state: 'ready',
        startedBy: 'conversation',
      },
      erasable: { name: 'Garden plan', brief: 'Plan the beds.' },
    },
  ]);

  await removeTestRecordKey(ctx.context.log, 1);

  const directory = await readTaskDirectory<Pick<TaskMessaging, 'directory'>>(ctx.context, {
    directory: [],
  });

  expect(directory.directory).toStrictEqual([
    {
      taskID: 'k3x9m2p7qa',
      name: 'k3x9m2p7qa',
      brief: '',
      wakeable: true,
      speaker: 'plain_task',
    },
  ]);
});

test('it lists a started task whose creation record names a brief message and holds no brief text', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.created',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'tide-1',
      payload: {
        taskID: 'tide-1',
        isConversation: false,
        state: 'ready',
        startedBy: 'conversation',
        briefMessageID: 'b7k2m9q4xa',
      },
      erasable: { name: 'Tide tables' },
    },
    {
      kind: 'task_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'tide-1',
      payload: {
        messageID: 'b7k2m9q4xa',
        from: 'conversation',
        to: 'tide-1',
        kind: 'request',
        replyTo: null,
        onBehalfOf: [],
        hop: 0,
        hopLimit: 6,
        wake: true,
        woke: true,
        opensWait: false,
        source: 'task:conversation',
      },
      erasable: { body: 'Find the high tides for Saturday.' },
    },
  ]);

  const empty: Pick<TaskMessaging, 'directory'> = { directory: [] };

  const read = await readTaskDirectory(ctx.context, empty);

  expect(read.directory.map((task) => [task.taskID, task.name])).toStrictEqual([
    ['tide-1', 'Tide tables'],
  ]);
});

test('it lists the task of a definition in force with the name, the brief and the wake of its version', async () => {
  const ctx = await setupTest();

  const empty: Pick<TaskMessaging, 'directory'> = { directory: [] };

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: {
      name: 'Water the tomatoes',
      brief: 'Water the greenhouse beds.',
      wakeable: true,
      persona: 'none',
    },
  });

  const directory = await readTaskDirectory(ctx.context, empty);

  expect(directory).toStrictEqual({
    directory: [
      {
        taskID,
        name: 'Water the tomatoes',
        brief: 'Water the greenhouse beds.',
        wakeable: true,
        speaker: 'plain_task',
      },
    ],
  });
});

test('it leaves the task of a definition out of force out of the directory', async () => {
  const ctx = await setupTest();

  const empty: Pick<TaskMessaging, 'directory'> = { directory: [] };

  await seedDefinitionTask(ctx, { definitionID: 'water-the-tomatoes', definitionHash: null });

  const result = await readTaskDirectory(ctx.context, empty);

  expect(result).toStrictEqual(empty);
});

test('it lists a task that task.start created as wakeable, with no key in its options', async () => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const taskID = await seedTask(ctx.context, {
    starter: starter.claim,
    name: 'Seed list',
    brief: 'List the seeds to order for spring.',
  });

  const directory = await readTaskDirectory<Pick<TaskMessaging, 'directory'>>(ctx.context, {
    directory: [],
  });

  expect(directory.directory).toStrictEqual([
    {
      taskID,
      name: 'Seed list',
      brief: 'List the seeds to order for spring.',
      wakeable: true,
      speaker: 'plain_task',
    },
  ]);
});

test('it lists a started task in the directory when its creation record holds no brief text', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.created',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 't4m2',
      payload: {
        taskID: 't4m2',
        isConversation: false,
        state: 'ready',
        startedBy: 'conversation',
        startStep: 'conversation:1',
        options: {
          model: null,
          profile: null,
          persona: 'none',
          memory: 'none',
          tools: [],
          report: 'wake',
          limits: { turns: 25, dollars: 2 },
        },
        briefMessageID: 'm7k2',
      },
      erasable: { name: 'Cafe scout' },
    },
  ]);

  const directory: readonly TaskProfile[] = [];

  const messaging = await readTaskDirectory(ctx.context, { directory });

  expect(messaging.directory.map((profile) => profile.taskID)).toStrictEqual(['t4m2']);
});

test('it lists a started task that names a runner, with an envelope and runner options in place of options', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.created',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 't5w3',
      payload: {
        taskID: 't5w3',
        isConversation: false,
        state: 'ready',
        startedBy: 'conversation',
        startStep: 'conversation:1',
        runner: 'night-watch',
        envelope: { report: 'wake', limits: { turns: 4, dollars: 1 } },
        runnerOptions: { target: 'build', depth: { levels: [1, 2] } },
        briefMessageID: 'm9k4',
      },
      erasable: { name: 'Night watch' },
    },
    {
      kind: 'task.created',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 't6s1',
      payload: {
        taskID: 't6s1',
        isConversation: false,
        state: 'ready',
        startedBy: 'conversation',
        startStep: 'conversation:2',
        runner: 'sandbox',
        options: {
          model: null,
          profile: null,
          persona: 'none',
          memory: 'none',
          tools: [],
          report: 'wake',
          limits: { turns: 25, dollars: 2 },
        },
        briefMessageID: 'm3d8',
      },
      erasable: { name: 'Tide tables' },
    },
  ]);

  const entries = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task.created'],
  });

  const directory: readonly TaskProfile[] = [];

  const messaging = await readTaskDirectory(ctx.context, { directory });

  const decoded = entries.map((entry) => taskCreatedCodec.tryDecodePartial(entry.record.payload));

  expect(messaging.directory.map((profile) => profile.taskID)).toStrictEqual(['t5w3', 't6s1']);
  expect(decoded.map((payload) => payload?.taskID)).toStrictEqual(['t5w3', 't6s1']);
});

test('it lists and reads a started task whose log holds task run records, a report shape and task run IDs on its calls', async () => {
  const ctx = await setupTest();

  const definitions = { snapshotHash: 'sha256:test' };

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.created',
      definitions,
      thread: 't4m2',
      payload: {
        taskID: 't4m2',
        isConversation: false,
        state: 'ready',
        startedBy: 'conversation',
        startStep: 'conversation:1',
        options: {
          model: null,
          profile: null,
          persona: 'none',
          memory: 'none',
          tools: ['tasks.list', 'task.message', 'task.report'],
          report: 'wake',
          limits: { turns: 25, dollars: 2 },
          reportShape: {
            type: 'object',
            additionalProperties: false,
            properties: { city: { type: 'string' } },
            required: ['city'],
          },
        },
        briefMessageID: 'm7k2',
      },
      erasable: { name: 'Cafe scout' },
    },
    {
      kind: 'task.run_opened',
      definitions,
      thread: 't4m2',
      payload: {
        taskID: 't4m2',
        runID: 'a3f9c2d4-1111-4222-8333-444455556666',
        openedByStep: 't4m2:1',
        origin: { kind: 'start', sequence: null },
        definitionID: null,
        definitionHash: null,
        triggerKey: null,
        carriesRunID: null,
        briefID: null,
        report: { mode: 'wake', target: 'conversation' },
        reportShape: {
          type: 'object',
          additionalProperties: false,
          properties: { city: { type: 'string' } },
          required: ['city'],
        },
        limits: { turns: 25, dollars: 2, calls: {} },
      },
    },
    {
      kind: 'tool_called',
      definitions,
      thread: 't4m2',
      payload: {
        callID: 'c9a1',
        runID: 't4m2',
        toolUseID: 'toolu_report',
        tool: 'task.report',
        taskRunID: 'a3f9c2d4-1111-4222-8333-444455556666',
      },
    },
    {
      kind: 'tool_result',
      definitions,
      thread: 't4m2',
      payload: {
        callID: 'c9a1',
        runID: 't4m2',
        toolUseID: 'toolu_report',
        outcome: 'result',
        actionID: null,
        sources: {},
        taskRunID: 'a3f9c2d4-1111-4222-8333-444455556666',
      },
    },
    {
      kind: 'task.failed_turn_spent',
      definitions,
      thread: 't4m2',
      payload: {
        taskID: 't4m2',
        dollars: 0.01,
        taskRunID: 'a3f9c2d4-1111-4222-8333-444455556666',
      },
    },
    {
      kind: 'task.run_report_requested',
      definitions,
      thread: 't4m2',
      payload: {
        taskID: 't4m2',
        runID: 'a3f9c2d4-1111-4222-8333-444455556666',
        stepKey: 't4m2:1',
        reportID: 'r8d2',
      },
      erasable: { summary: 'Found two cafes.', fields: { city: 'Lyon' } },
    },
    {
      kind: 'task.run_ended',
      definitions,
      thread: 't4m2',
      payload: {
        taskID: 't4m2',
        runID: 'a3f9c2d4-1111-4222-8333-444455556666',
        cause: 'reported',
        detail: {},
        endedBy: 'step:t4m2:1',
        definitionID: null,
        triggerKey: null,
        carriesRunID: null,
        used: { turns: 1, dollars: 0.01, calls: {} },
        reportID: 'r8d2',
        reportTo: 'conversation',
        delivery: 'wake',
      },
      erasable: { body: 'Found two cafes.' },
    },
  ]);

  const directory: readonly TaskProfile[] = [];

  const messaging = await readTaskDirectory(ctx.context, { directory });

  const entries = await readRecords(ctx.context.log, {
    afterSequence: 0,
    thread: 't4m2',
  });

  const calls = entries
    .filter((entry) => entry.record.kind === 'tool_called')
    .map((entry) => toolCalledCodec.decode(entry.record.payload).tool);

  const results = entries
    .filter((entry) => entry.record.kind === 'tool_result')
    .map((entry) => toolResultCodec.decode(entry.record.payload).outcome);

  expect(messaging.directory.map((profile) => profile.taskID)).toStrictEqual(['t4m2']);
  expect(entries).toHaveLength(7);
  expect(calls).toStrictEqual(['task.report']);
  expect(results).toStrictEqual(['result']);
});

test('it lists a started task whose log holds a disposable mark, a change of the mark and a close by nixie', async () => {
  const ctx = await setupTest();

  const definitions = { snapshotHash: 'sha256:test' };

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.created',
      definitions,
      thread: 't2n7',
      payload: {
        taskID: 't2n7',
        isConversation: false,
        state: 'ready',
        startedBy: 'conversation',
        startStep: 'conversation:1',
        options: {
          model: null,
          profile: null,
          persona: 'none',
          memory: 'none',
          tools: ['tasks.list', 'task.message', 'task.report'],
          report: 'wake',
          limits: { turns: 25, dollars: 2 },
        },
        briefMessageID: 'm3k8',
        disposable: true,
      },
      erasable: { name: 'Market prices' },
    },
    {
      kind: 'task.mark_set',
      definitions,
      thread: 't2n7',
      payload: { taskID: 't2n7', disposable: false },
    },
    {
      kind: 'task.closed',
      definitions,
      thread: 't2n7',
      payload: { taskID: 't2n7', stepKey: null, timerIDs: [], closedBy: 'nixie' },
    },
  ]);

  const directory: readonly TaskProfile[] = [];

  const messaging = await readTaskDirectory(ctx.context, { directory });
  const ended = await readStartedTaskIDs(ctx.context, { end: 'ended' });

  expect(messaging.directory.map((profile) => profile.taskID)).toStrictEqual(['t2n7']);
  expect(ended).toStrictEqual(['t2n7']);
});

test('it lists a started task whose creation record holds the conversation log option', async () => {
  const ctx = await setupTest();

  const [created] = await writeRecords(ctx.context.log, [
    {
      kind: 'task.created',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 't8p6',
      payload: {
        taskID: 't8p6',
        isConversation: false,
        state: 'ready',
        startedBy: 'conversation',
        startStep: 'conversation:1',
        options: {
          model: null,
          profile: null,
          persona: 'default',
          memory: 'read',
          log: 'conversation',
          tools: [],
          report: 'wake',
          limits: { turns: 25, dollars: 2 },
        },
        briefMessageID: 'm5r1',
      },
      erasable: { name: 'Note taker' },
    },
  ]);

  invariant(created);

  const directory: readonly TaskProfile[] = [];

  const messaging = await readTaskDirectory(ctx.context, { directory });

  expect(taskCreatedCodec.tryDecodePartial(created.payload)?.taskID).toBe('t8p6');
  expect(messaging.directory.map((profile) => profile.taskID)).toStrictEqual(['t8p6']);
});
