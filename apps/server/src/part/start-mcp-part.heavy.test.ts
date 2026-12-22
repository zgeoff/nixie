import { expect, onTestFinished, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { hashToolForm, mcpInboxKinds } from '@heynixie/mcp';
import { buildToolForm, readListedTools, startStandInMcp } from '@heynixie/mcp/test-utils';
import { defaultProposalConfig, readProposal } from '@heynixie/proposals';
import { inboxKinds, readInbox, toolChangedCodec } from '@heynixie/tasks/inbox';
import type { TasksContext } from '@heynixie/tasks/task';
import { tasksProjections } from '@heynixie/tasks/task';
import {
  buildTestDefinitionStore,
  buildTestRunSettings,
  buildTestTaskRunners,
  seedDefinitionTask,
  seedOpenDefinitionRun,
} from '@heynixie/tasks/test-utils';
import { createBackgroundWork } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { startMcpPart } from './start-mcp-part';

async function setupTest() {
  inboxKinds.set(mcpInboxKinds);

  onTestFinished(() => {
    inboxKinds.set([]);
  });

  const standIn = await startStandInMcp({
    tools: [{ name: 'item_get', description: 'Read one item.', inputSchema: { type: 'object' } }],
    extraProjections: tasksProjections,
  });

  await standIn.signIn(standIn.mcp);

  const definitionStore = buildTestDefinitionStore();

  const context: TasksContext = {
    log: standIn.test.log,
    clock: standIn.test.clock,
    definitions: standIn.test.context.definitions,
    runSettings: buildTestRunSettings(),
    runners: buildTestTaskRunners(),
    readDefinitionVersion: definitionStore.readDefinitionVersion,
    readDefinitionRunPolicy: definitionStore.readDefinitionRunPolicy,
    readDefinitionNextFire: definitionStore.readDefinitionNextFire,
  };

  const background = createBackgroundWork({ onError: () => {} });

  onTestFinished(async () => {
    await background.stop(1000);
  });

  const part = await startMcpPart(
    {
      context,
      credentials: { store: standIn.held.store },
      heldSlot: { read: () => ({ backend: standIn.held.backend }) },
      config: { time: { default_zone: 'UTC' } },
      background,
      cleanup: {
        defer: (stop) => {
          onTestFinished(stop);

          return Promise.resolve();
        },
      },
      log: () => {},
    },
    {
      listingTimeoutSeconds: 5,
      resultTextChars: 100_000,
      servers: { tracker: standIn.facts },
    },
    { find: () => null },
    { lapseDays: { ...defaultProposalConfig.lapseDays, mcp: 2 } },
  );

  return {
    ...standIn,
    part,
    startRun: async (definitionID: string, tools: readonly string[]) => {
      const definitionHash = `${definitionID}-hash`;

      const taskID = await seedDefinitionTask(
        { context, definitionStore, writer: standIn.test.log.writer },
        { definitionID, definitionHash, version: { tools } },
      );

      await seedOpenDefinitionRun(context, { taskID, definitionID, definitionHash });

      return taskID;
    },
    readNotes: async () => {
      const records = await readRecords(standIn.test.log, {
        afterSequence: 0,
        kinds: ['tool_changed'],
      });

      return records.map((entry) => entry.record.thread);
    },
    readTaskNotes: async (taskID: string) => {
      const inbox = await readInbox(context, taskID);

      return inbox
        .filter((record) => record.kind === toolChangedCodec.kind)
        .map((record) => record.payload);
    },
  };
}

test('it leaves a change note in the conversation and in each task whose run holds the tool, when a listing that the part started moves a pin', async () => {
  const ctx = await setupTest();
  const chase = await ctx.startRun('chase-items', ['tracker.*']);

  await ctx.startRun('water-plants', ['notes_read']);
  await ctx.part.list('tracker');

  ctx.site.setTools([
    { name: 'item_get', description: 'Read one item, newly.', inputSchema: { type: 'object' } },
  ]);

  await ctx.part.list('tracker');

  const notes = await ctx.readNotes();

  expect(notes).toStrictEqual(['conversation', chase]);
});

test('it lapses an accept proposal of a tool after the days that the config sets for the family', async () => {
  const ctx = await setupTest();

  await ctx.part.list('tracker');

  ctx.site.setTools([
    {
      name: 'item_get',
      description: 'Read one item.',
      inputSchema: { type: 'object', properties: { owner: { type: 'string' } } },
    },
  ]);

  await ctx.part.list('tracker');

  const allowed = await ctx.part.allow('tracker.item_get');

  invariant(allowed.status === 'proposed');

  const row = await readProposal(ctx.test.log.writer.db, allowed.proposalID);

  expect(row?.lapsesAt).toBe(ctx.test.clock.now() + 2 * 24 * 60 * 60 * 1000);
});

test('it lists the tools of a configured server to a task run that names the whole server, as the tool endpoint serves them', async () => {
  const ctx = await setupTest();
  const listed = await readListedTools(ctx, ['tracker.*'], ctx.part.tools);

  expect(listed).toStrictEqual([{ name: 'tracker.item_get', description: 'Read one item.' }]);
});

test('it leaves a note that says a dropped tool is gone in the conversation and in each task that holds it, when a listing that the part started drops it', async () => {
  const ctx = await setupTest();
  const chase = await ctx.startRun('chase-items', ['tracker.*']);

  await ctx.startRun('water-plants', ['notes_read']);
  await ctx.part.list('tracker');

  ctx.site.setTools([]);

  await ctx.part.list('tracker');

  const notes = await ctx.readNotes();

  expect(notes).toStrictEqual(['conversation', chase]);
});

test('it leaves a gone note and then a listed again note in a task that holds an overridden tool, when a listing drops it and a later one returns it', async () => {
  const ctx = await setupTest();
  const chase = await ctx.startRun('chase-items', ['tracker.item_get']);

  ctx.setOverrides({
    tracker: {
      item_get: {
        effects: ['read'],
        destinations: [],
        amount: null,
        content: null,
        reconcile: null,
      },
    },
  });

  await ctx.part.list('tracker');

  ctx.site.setTools([]);

  await ctx.part.list('tracker');

  ctx.site.setTools([
    { name: 'item_get', description: 'Read one item.', inputSchema: { type: 'object' } },
  ]);

  await ctx.part.list('tracker');

  const notes = await ctx.readTaskNotes(chase);

  const hash = hashToolForm(
    buildToolForm({
      title: null,
      inputSchema: { type: 'object' },
      annotations: null,
    }),
  );

  expect(notes).toStrictEqual([
    { tool: 'tracker.item_get', fromHash: hash, toHash: null },
    { tool: 'tracker.item_get', fromHash: null, toHash: hash },
  ]);
});
