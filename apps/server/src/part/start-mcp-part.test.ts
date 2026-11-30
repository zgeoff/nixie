import { expect, onTestFinished, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { mcpInboxKinds } from '@heynixie/mcp';
import { readListedTools, startStandInMcp } from '@heynixie/mcp/test-utils';
import { defaultProposalConfig, readProposal } from '@heynixie/proposals';
import { inboxKinds, readInbox } from '@heynixie/tasks/inbox';
import type { TasksContext } from '@heynixie/tasks/task';
import { tasksProjections } from '@heynixie/tasks/task';
import {
  buildTestDefinitionStore,
  buildTestRunSettings,
  buildTestTaskRunners,
  seedDefinitionTask,
  seedOpenDefinitionRun,
} from '@heynixie/tasks/test-utils';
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

  await standIn.approveServer();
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

  const part = await startMcpPart(
    {
      context,
      credentials: { store: standIn.held.store },
      heldSlot: { read: () => ({ backend: standIn.held.backend }) },
      config: { time: { default_zone: 'UTC' } },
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
    readInboxNotes: async (taskID: string) => {
      const inbox = await readInbox(context, taskID);

      const [kind] = mcpInboxKinds;

      invariant(kind, 'the mcp section adds the tool change kind');

      return inbox
        .filter((record) => record.kind === kind.kind)
        .map((record) =>
          kind.render(record, { at: 'now', ownerName: null, mint: () => 'block-1' }),
        );
    },
    readNotes: async () => {
      const records = await readRecords(standIn.test.log, {
        afterSequence: 0,
        kinds: ['tool_changed'],
      });

      return records.map((entry) => entry.record.thread);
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

test('it lists the new form of a changed tool at the next step of a task, with a note that says so', async () => {
  const ctx = await setupTest();
  const chase = await ctx.startRun('chase-items', ['tracker.*']);

  await ctx.part.list('tracker');

  const first = await readListedTools(ctx, ['tracker.*'], ctx.part.tools);

  ctx.site.setTools([
    { name: 'item_get', description: 'Read one item, newly.', inputSchema: { type: 'object' } },
  ]);

  await ctx.part.list('tracker');

  const second = await readListedTools(ctx, ['tracker.*'], ctx.part.tools);
  const notes = await ctx.readInboxNotes(chase);

  expect([first, second, notes.length]).toStrictEqual([
    [{ name: 'tracker.item_get', description: 'Read one item.' }],
    [{ name: 'tracker.item_get', description: 'Read one item, newly.' }],
    1,
  ]);

  expect(notes[0]).toContain('tracker.item_get changed on its server');
  expect(notes[0]).toContain('The tool list holds the new form.');
});

test('it leaves a note that says a dropped tool is gone in each task that holds it, and lists the tool no more', async () => {
  const ctx = await setupTest();
  const chase = await ctx.startRun('chase-items', ['tracker.*']);

  await ctx.part.list('tracker');

  ctx.site.setTools([]);

  await ctx.part.list('tracker');

  const listed = await readListedTools(ctx, ['tracker.*'], ctx.part.tools);
  const notes = await ctx.readInboxNotes(chase);

  expect(listed).toStrictEqual([]);
  expect(notes).toHaveLength(1);
  expect(notes[0]).toContain('tracker.item_get is gone');
});
