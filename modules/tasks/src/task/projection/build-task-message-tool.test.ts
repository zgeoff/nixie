import { expect, test } from 'bun:test';
import { readRecords, writeRecords } from '@heynixie/log/records';
import { buildToolRegistry } from '@heynixie/tools/registry';
import {
  buildMockToolCall,
  buildMockToolContext,
  testToolTextValues,
} from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { createConversationTask } from '../../conversation/create-conversation-task';
import { readRunRows } from '../../run/read-run-rows';
import { buildStepRunID } from '../../step/build-step-run-id';
import { createTestConversationClaim } from '../../test-utils/create-test-conversation-claim';
import { seedClosedTask } from '../../test-utils/seed-closed-task';
import { seedConversationStep } from '../../test-utils/seed-conversation-step';
import { seedDefinitionTask } from '../../test-utils/seed-definition-task';
import { seedTask } from '../../test-utils/seed-task';
import { startTestTasks } from '../../test-utils/start-test-tasks';
import { writeTestTriggerFire } from '../../test-utils/write-test-trigger-fire';
import type { TasksTables } from '../../types';
import { createSystemTask } from '../create-system-task';
import { buildTaskMessageTool } from './build-task-message-tool';
import { claimTask } from './claim-task';

async function setupTest() {
  const tasks = await startTestTasks();

  return { ...tasks, db: tasks.writer.db.$extendTables<TasksTables>() };
}

test('it sends the message and answers with its ID, its hop and that it woke the task', async () => {
  const ctx = await setupTest();

  await createSystemTask(ctx.context, 'planner');
  await createConversationTask(ctx.context);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  const tool = buildTaskMessageTool(ctx.context, {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: true,
        speaker: 'plain_task',
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.message',
      input: { to: 'conversation', kind: 'report', body: 'The week is planned.' },
    }),
    buildMockToolContext({ run: { thread: 'planner', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { messageID: expect.toBeString(), woke: true, hop: 1 },
  });
});

test('it tells the sender, in a note, why a message past the hop limit did not wake the task', async () => {
  const ctx = await setupTest();

  await createSystemTask(ctx.context, 'planner');
  await createConversationTask(ctx.context);

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await ctx.db.updateTable('tasks').set({ step_hop: 2 }).where('task_id', '=', 'planner').execute();

  const tool = buildTaskMessageTool(ctx.context, {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: true,
        speaker: 'plain_task',
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 2,
    ownerName: 'Robin',
    agentName: null,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.message',
      input: { to: 'conversation', kind: 'chat', body: 'Still planning.' },
    }),
    buildMockToolContext({ run: { thread: 'planner', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      messageID: expect.toBeString(),
      woke: false,
      hop: 3,
      note: expect.stringMatching(
        /^Delivered to Conversation as \w+\. It did not wake them, because this exchange reached 2 messages with no message from Robin, timer or outside event\./u,
      ),
    },
  });
});

test('it tells the sender of a question to an asleep task that a reply arrives as a new message', async () => {
  const ctx = await setupTest();

  await createSystemTask(ctx.context, 'planner');
  await createSystemTask(ctx.context, 'sweeper');

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  const tool = buildTaskMessageTool(ctx.context, {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: true,
        speaker: 'plain_task',
      },
      {
        taskID: 'sweeper',
        name: 'Sweeper',
        brief: 'Saves memory.',
        wakeable: false,
        speaker: 'plain_task',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.message',
      input: { to: 'sweeper', kind: 'question', body: 'Did the gym note save?' },
    }),
    buildMockToolContext({ run: { thread: 'planner', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      messageID: expect.toBeString(),
      woke: false,
      hop: 1,
      note: 'Sweeper is asleep and reads this at its next run. A reply, if any, arrives as a new message.',
    },
  });
});

test('it takes no argument that names the messages that asked', async () => {
  const ctx = await setupTest();

  const tool = buildTaskMessageTool(ctx.context, {
    directory: [],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  const registry = buildToolRegistry([tool], testToolTextValues);

  const parsed = registry.findTool('task.message')?.parseInput({
    to: 'conversation',
    kind: 'request',
    body: 'Book the table.',
    onBehalfOf: ['#1'],
  });

  expect(parsed?.isValid).toBe(false);
});

test('it refuses a message to a task the caller cannot message, pointing at task.list', async () => {
  const ctx = await setupTest();

  await createSystemTask(ctx.context, 'planner');

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  const tool = buildTaskMessageTool(ctx.context, {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: true,
        speaker: 'plain_task',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.message',
      input: { to: 'gardener', kind: 'chat', body: 'Hello.' },
    }),
    buildMockToolContext({ run: { thread: 'planner', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'no task you can message has the ID gardener; task.list gives the IDs',
  });
});

test('it refuses a message to a closed task, and names it', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Ask the garden plan about tulips.');

  const taskID = await seedClosedTask(ctx.context, {
    starter: claim,
    name: 'Garden plan',
    brief: 'Plan the beds.',
  });

  const tool = buildTaskMessageTool(ctx.context, {
    directory: [
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.message',
      input: { to: taskID, kind: 'question', body: 'Will tulips fit in bed two?' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'Garden plan has ended and takes no messages; start a new task for more work',
  });
});

test("it refuses a reply to the brief ID of a definition's task run, which names no message", async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { name: 'Water the tomatoes', brief: 'Water the tomatoes at dawn.' },
  });

  await createConversationTask(ctx.context);

  await writeTestTriggerFire(ctx.context, taskID, {
    definitionHash: 'hash-1',
    dedupeKey: 'fire-1',
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  invariant(claim);

  const [run] = await readRunRows(ctx.writer.db, taskID);

  const briefID = run?.opened.briefID;

  invariant(briefID !== undefined && briefID !== '');

  const tool = buildTaskMessageTool(ctx.context, {
    directory: [
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.message',
      input: { to: 'conversation', kind: 'reply', body: 'Done.', replyTo: briefID },
    }),
    buildMockToolContext({ run: { thread: taskID, stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: `replyTo names ${briefID}, which is no message sent to you`,
  });
});

test('it refuses a call that comes from no step, and sends nothing', async () => {
  const ctx = await setupTest();

  await createSystemTask(ctx.context, 'planner');
  await createConversationTask(ctx.context);
  await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  const tool = buildTaskMessageTool(ctx.context, {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: true,
        speaker: 'plain_task',
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.message',
      input: { to: 'conversation', kind: 'chat', body: 'Hello.' },
    }),
    buildMockToolContext({ run: { thread: 'planner' } }),
  );

  const messages = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task_message'],
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'this call comes from a step that no longer holds its task, so nixie sent nothing',
  });

  expect(messages).toStrictEqual([]);
});

test("it sends the conversation's message to a started task, with no note for a message that woke it", async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Add tulips to the garden plan.');

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.created',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'k3x9m2p7qa',
      payload: {
        taskID: 'k3x9m2p7qa',
        isConversation: false,
        state: 'waiting',
        startedBy: 'conversation',
      },
      erasable: { name: 'Garden plan', brief: 'Plan the beds.' },
    },
  ]);

  const tool = buildTaskMessageTool(ctx.context, {
    directory: [
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.message',
      input: { to: 'k3x9m2p7qa', kind: 'request', body: 'Robin wants tulips in bed two.' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { messageID: expect.toBeString(), woke: true, hop: 1 },
  });
});

test("it writes only the task message for the conversation's message about an unread one", async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Add tulips to the garden plan.');

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.created',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'k3x9m2p7qa',
      payload: {
        taskID: 'k3x9m2p7qa',
        isConversation: false,
        state: 'waiting',
        startedBy: 'conversation',
      },
      erasable: { name: 'Garden plan', brief: 'Plan the beds.' },
    },
  ]);

  const before = await readRecords(ctx.context.log, { afterSequence: 0 });

  const tool = buildTaskMessageTool(ctx.context, {
    directory: [
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  await tool.run(
    buildMockToolCall({
      tool: 'task.message',
      input: { to: 'k3x9m2p7qa', kind: 'request', body: 'Robin wants tulips in bed two.' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  const written = await readRecords(ctx.context.log, {
    afterSequence: before.at(-1)?.record.sequence ?? 0,
  });

  expect(written.map((entry) => entry.record.kind)).toStrictEqual(['task_message']);
});

test.each([
  ['wake', 'report', true],
  ['next_turn', 'report', true],
  ['none', 'report', true],
  ['next_turn', 'progress', true],
] as const)(
  'it sends a %2$s from a task started with report %1$s to its starter with woke %3$s',
  async (report, kind, woke) => {
    const ctx = await setupTest();
    const starter = await seedConversationStep(ctx.context);

    const taskID = await seedTask(ctx.context, {
      starter: starter.claim,
      name: 'Tide tables',
      brief: 'Find the high tides for Saturday.',
      options: { report },
    });

    const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

    invariant(claim);

    const tool = buildTaskMessageTool(ctx.context, {
      directory: [
        {
          taskID: 'conversation',
          name: 'Conversation',
          brief: 'Talks.',
          wakeable: true,
          speaker: 'conversation',
        },
      ],
      unlisted: [],
      hopLimit: 20,
      ownerName: 'Robin',
      agentName: null,
    });

    const outcome = await tool.run(
      buildMockToolCall({
        tool: 'task.message',
        input: { to: 'conversation', kind, body: 'High tide is at 06:42.' },
      }),
      buildMockToolContext({ run: { thread: taskID, stepRunID: buildStepRunID(claim) } }),
    );

    expect(outcome).toStrictEqual({
      status: 'ok',
      result: { messageID: expect.toBeString(), woke, hop: 1 },
    });
  },
);
