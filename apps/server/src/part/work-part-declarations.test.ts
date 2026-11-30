import { expect, onTestFinished, test } from 'bun:test';
import {
  buildTaskDefineTool,
  buildTasksDefinitionsTool,
  makeReadDefinitionRunPolicy,
  readDefinitionVersion,
} from '@heynixie/definitions';
import { startTestDefinitions } from '@heynixie/definitions/test-utils';
import { parseJSONObject, readRecords } from '@heynixie/log/records';
import { renderSessionMessages } from '@heynixie/sessions/turn';
import { writeStepCommit } from '@heynixie/tasks/runner';
import { buildTasksRunsTool } from '@heynixie/tasks/runs';
import { claimTask, readTaskDirectory, readUnlistedProfiles } from '@heynixie/tasks/task';
import { seedConversationStep, writeTestTaskMessage } from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { buildMockToolCall, buildMockToolContext } from '@heynixie/tools/test-utils';
import { buildScheduleSource } from '@heynixie/triggers/schedule';
import { deliverTriggerBatch } from '@heynixie/triggers/source';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { runHostCommand } from '../test-utils/run-host-command';
import type { HeldTasks } from '../test-utils/seed-held-tasks';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

test('it logs a skill export that fails at the error level', async () => {
  // nothing listens on the discard port, so the export's first request fails
  const nixie = await startInProcessNixie({
    extraDefinitions: [
      'export: { repository: harbour/definitions, api_url: "https://127.0.0.1:9" }',
    ],
    extraSecrets: ['definitions_export_token: token-a'],
  });

  const clients = await createTestClient(nixie);

  nixie.guest.addReplies(
    {
      toolUse: {
        name: 'skill_write',
        input: {
          name: 'tide-tables',
          files: [
            {
              path: 'SKILL.md',
              text: '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
            },
          ],
        },
      },
    },
    { text: 'Proposed.' },
  );

  await sendClientMessage(
    clients.client,
    { text: 'Write a skill for reading tide tables.' },
    'Proposed.',
  );

  const listed = await runHostCommand(nixie.configPath, ['skill-pending']);

  const [{ proposalID, skillHash }] = z
    .tuple([z.object({ proposalID: z.string(), skillHash: z.string() })])
    .parse(JSON.parse(listed.stdout));

  await runHostCommand(nixie.configPath, ['skill-approve', proposalID, '--hash', skillHash]);

  const failed = await nixie.waitForLogEvent('definitions.export_failed');

  expect(failed).toMatchObject({ level: 'error' });
});

test('it runs a held started task at server start, and leaves a held task that the user paused paused', async () => {
  const seeded = Promise.withResolvers<HeldTasks>();

  const nixie = await startInProcessNixie({
    roleModelURLs: { task: 'http://127.0.0.1:4040' },
    beforeStart: async (_files, seed) => {
      const held = await seed.heldTasks();

      seeded.resolve(held);
    },
  });

  const held = await seeded.promise;
  const revived = await nixie.waitForLogEvent('tasks.held_revived');

  await waitForCondition(() =>
    nixie.guest.received.some((received) => received.owner === held.heldID),
  );

  const paused = nixie.guest.received.filter((received) => received.owner === held.pausedID);

  expect(revived['tasks']).toBe(1);
  expect(paused).toStrictEqual([]);
});

test('it claims no call task at server start while the config has no voice section', async () => {
  const seeded = Promise.withResolvers<{ readonly held: HeldTasks; readonly callTaskID: string }>();

  const nixie = await startInProcessNixie({
    roleModelURLs: { task: 'http://127.0.0.1:4040' },
    beforeStart: async (_files, seed) => {
      const callTaskID = await seed.callTask();
      const held = await seed.heldTasks();

      seeded.resolve({ held, callTaskID });
    },
  });

  const tasks = await seeded.promise;

  // the held task is claimed by a pool that runs beside the one that would claim the call task
  await waitForCondition(() =>
    nixie.guest.received.some((received) => received.owner === tasks.held.heldID),
  );

  nixie.signalStop();

  const exited = await nixie.waitForExit();

  expect(
    exited.records.filter(
      (record) => record.thread === tasks.callTaskID && record.kind !== 'task.created',
    ),
  ).toStrictEqual([]);
});

async function setupTest() {
  const definitionSchema = z.object({ definitionID: z.string() });
  const definitionsSchema = z.object({ definitions: z.array(definitionSchema) });

  const ctx = await startTestDefinitions();

  ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

  const chatOptions = {
    readDefinitions: () => ctx.context,
    readZone: () => Promise.resolve('UTC'),
  };

  const define = buildTaskDefineTool(chatOptions);
  const list = buildTasksDefinitionsTool(chatOptions);

  const tasks = {
    ...ctx.tasks,
    readDefinitionVersion,
    readDefinitionRunPolicy: makeReadDefinitionRunPolicy({ turns: 25, dollars: 2 }),
  };

  const runs = buildTasksRunsTool(tasks, { directory: [] });

  const source = buildScheduleSource({
    db: ctx.writer.db,
    clock: ctx.clock,
    readZone: () => Promise.resolve('UTC'),
    readLastMessageAt: () => Promise.resolve(null),
  });

  return {
    ...ctx,
    tasks,
    runDefine: (input: object) => {
      const parsed = parseJSONObject(JSON.stringify(input));
      const call = buildMockToolCall({ tool: 'task.define', input: parsed });

      return define.run(call, buildMockToolContext());
    },
    readDefinitionIDs: async () => {
      const outcome = await list.run(
        buildMockToolCall({ tool: 'tasks.definitions' }),
        buildMockToolContext(),
      );

      invariant(outcome.status === 'ok');

      const listed = definitionsSchema.parse(outcome.result);

      return listed.definitions.map((entry) => entry.definitionID);
    },
    readRuns: () =>
      runs.run(
        buildMockToolCall({ tool: 'tasks.runs', input: {} }),
        buildMockToolContext({ run: { thread: 'conversation' } }),
      ),
    fireOnce: async (instant: string) => {
      const controller = new AbortController();

      onTestFinished(async () => {
        controller.abort();

        await source.stop();
      });

      await source.start({
        cursor: null,
        deliver: (batch) => deliverTriggerBatch(ctx.core, 'schedule', batch),
        reportHealth: () => {},
        signal: controller.signal,
      });

      await waitForCondition(() => ctx.clock.countPending() === 1);

      ctx.clock.advance(Date.parse(instant) - ctx.clock.now());

      await waitForCondition(async () => {
        const fired = await readRecords(ctx.log, { afterSequence: 0, kinds: ['trigger.fired'] });

        return fired.length === 1;
      });
    },
    waitForSettled: () =>
      waitForCondition(async () => {
        const found = await readRecords(ctx.log, {
          afterSequence: 0,
          kinds: ['definition.settled'],
        });

        return found.length === 1;
      }),
  };
}

test('it lists the ended run of a one-off after its definition left the definitions list, with its name and the source one-off', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  await ctx.runDefine({
    name: 'Book the dentist',
    brief: 'Book the dentist.',
    trigger: { at: '2027-03-12T08:00:00Z' },
  });

  const before = await ctx.readDefinitionIDs();

  await ctx.fireOnce('2027-03-12T08:01:00Z');
  await ctx.waitForSettled();

  const claim = await claimTask(ctx.tasks, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim, 'the fire is ready to claim');

  await writeStepCommit(ctx.tasks, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    run: { activity: 'worked', report: { summary: 'Booked the dentist for Tuesday.' } },
  });

  const after = await ctx.readDefinitionIDs();
  const listed = await ctx.readRuns();

  expect({ before, after, listed }).toStrictEqual({
    before: ['book-the-dentist'],
    after: [],
    listed: {
      status: 'ok',
      result: {
        runs: [
          {
            run: expect.toBeString(),
            task: claim.lease.workID,
            name: 'Book the dentist',
            source: 'one-off',
            startedAt: expect.toBeString(),
            endedAt: expect.toBeString(),
            outcome: 'done',
            report: 'Booked the dentist for Tuesday.',
            isReportClipped: false,
          },
        ],
        nextCursor: null,
      },
    },
  });
});

test('it names the task of a one-off from chat for a label once the task run ended and the definition left force', async () => {
  const ctx = await setupTest();

  await ctx.seed();

  await ctx.runDefine({
    name: 'Book the dentist',
    brief: 'Book the dentist.',
    trigger: { at: '2027-03-12T08:00:00Z' },
  });

  await ctx.fireOnce('2027-03-12T08:01:00Z');
  await ctx.waitForSettled();

  const claim = await claimTask(ctx.tasks, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim, 'the fire is ready to claim');

  await seedConversationStep(ctx.tasks);

  const messaging = await readTaskDirectory(ctx.tasks, {
    directory: [
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks with the owner.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  const sent = await writeTestTaskMessage(ctx.tasks, messaging, {
    from: claim.lease.workID,
    to: 'conversation',
    kind: 'report',
    body: 'Booked the dentist for Tuesday.',
    replyTo: null,
    onBehalfOf: [],
    wake: true,
  });

  invariant(sent.status === 'sent', 'the report was sent');

  await writeStepCommit(ctx.tasks, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    run: { activity: 'worked', report: { summary: 'Booked the dentist for Tuesday.' } },
  });

  const unlisted = await readUnlistedProfiles(ctx.tasks, messaging.directory);
  const inbox = await readRecords(ctx.log, { afterSequence: 0, kinds: ['task_message'] });

  const rendered = renderSessionMessages(
    inbox.map((entry) => entry.record),
    { defaultZone: 'UTC', now: new Date(ctx.clock.now()) },
    { messaging: { ...messaging, unlisted }, wake: { hop: 0, cause: { kind: 'owner' } } },
  );

  expect(rendered).toInclude(
    `from="nixie (task: Book the dentist (${claim.lease.workID}))" kind="report"`,
  );
});
