import { expect, test } from 'bun:test';
import { budgetProjections } from '@heynixie/budgets';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { readRecords, removeRecordKey } from '@heynixie/log/records';
import { modelsConfigSchema } from '@heynixie/models';
import { sandboxesProjection } from '@heynixie/sandbox';
import { buildRunSettings } from '@heynixie/sessions/runner';
import { buildSeeder, startTestSessionHost } from '@heynixie/sessions/test-utils';
import { startWorkerTool } from '@heynixie/sessions/worker';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import { tasksProjections } from '@heynixie/tasks/task';
import { buildMockToolContext, withTestToolClient } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import type { ProxyCalls } from '../call/types';
import { buildServerFacts } from '../test-utils/build-server-facts';
import { buildToolForm } from '../test-utils/build-tool-form';
import { startStandInMcp } from '../test-utils/start-stand-in-mcp';
import { startTestMcp } from '../test-utils/start-test-mcp';
import { createToolCatalog } from './create-tool-catalog';

async function setupTest() {
  const mcp = await startTestMcp();

  const calls: ProxyCalls = {
    clear: () => Promise.resolve({ kind: 'cleared', pinnedHash: null }),
    send: () => Promise.resolve({ kind: 'failed', message: 'was never called' }),
  };

  const catalog = createToolCatalog(
    mcp.log,
    calls,
    () => Promise.resolve(),
    () => Promise.resolve({ definitionsHash: 'sha256:test', servers: {} }),
  );

  return {
    mcp,
    catalog,

    // erases the form of every tool a listing held, as a forget of the listing records does
    eraseForms: async () => {
      const db = mcp.log.writer.db.$extendTables<{
        records: { sequence: number; key_id: string | null; kind: string };
      }>();

      const rows = await db
        .selectFrom('records')
        .select('key_id')
        .where('kind', '=', 'mcp.tool_listed')
        .execute();

      for (const row of rows) {
        await removeRecordKey(mcp.log, row.key_id ?? '');
      }
    },

    // A proxy over a stand-in server whose catalog is the one tool source of a session host, and a
    // worker tool that runs its workers' calls through that host's tool endpoint.
    startWorkerHost: async () => {
      const standIn = await startStandInMcp({
        tools: [
          {
            name: 'item_get',
            description: 'Read one item.',
            inputSchema: {
              type: 'object',
              properties: { id: { type: 'string' } },
              required: ['id'],
            },
            annotations: { readOnlyHint: true },
          },
        ],
        extraProjections: [...tasksProjections, ...budgetProjections, sandboxesProjection],
      });

      await standIn.approveServer();
      await standIn.signIn(standIn.mcp);

      const models = modelsConfigSchema.parse({
        profiles: {
          'chat-direct': {
            harness: 'agent-sdk',
            base_url: 'https://models.example.test',
            credential: 'deployment:anthropic',
            auth_header: 'x-api-key',
            model: 'claude-test-1',
            effort: 'low',
            prices: {
              input: 3,
              cache_write: 3.75,
              cache_write_1h: 6,
              cached_input: 0.3,
              output: 15,
            },
          },
        },
        roles: { conversation: 'chat-direct', task: 'chat-direct', worker: 'chat-direct' },
      });

      const credentials = await createTestCredentials({
        model_credentials: { anthropic: 'not-a-real-key' },
      });

      const host = await startTestSessionHost({
        shared: {
          log: standIn.test.log,
          clock: standIn.test.clock,
          definitions: standIn.test.context.definitions,
        },
        sources: [standIn.mcp.tools],
        tools: [],
        runSettings: buildRunSettings({ models, credentials, hopLimit: 20, logger: () => {} }),
      });

      const worker = await startWorkerTool({
        models,
        credentials,
        sandboxes: host.sandboxes,
        images: {
          conversation: 'nixie-conversation-0123456789ab',
          codex: 'nixie-codex-0123456789ab',
        },
        log: host.context.log,
        definitions: host.context.definitions,
        clock: host.context.clock,
        logger: () => {},
        readTools: () => host.endpoint,
        skills: {
          readList: (run) => run.skills ?? [],
          readCovering: () => Promise.resolve([]),
          readCatalog: () => Promise.resolve('<skills></skills>'),
        },
      });

      host.defer(() => worker.stop());

      return {
        ...standIn,
        host,
        seed: buildSeeder(host),
        workerTool: worker.buildTool({
          memoryTools: { read: ['memory.recall'], write: ['memory.remember'] },
          conversationTools: ['forget.message'],
          models: [],
        }),
        writeMessage: (taskID: string, text: string) =>
          writeInboxRecords(host.context, [
            {
              kind: 'owner_message',
              definitions: host.context.definitions(),
              thread: taskID,
              erasable: { text },
            },
          ]),
        readNewestRecord: async () => {
          const [newest] = await readRecords(host.context.log, {
            afterSequence: 0,
            order: 'newest',
            limit: 1,
          });

          return newest ?? null;
        },

        // the form of the tool that the guest of the turn now being run reads
        readTurnTools: async () => {
          const received = host.guest.received.at(-1);

          invariant(received, 'the turn reached the guest');
          invariant(received.frame.type === 'turn', 'only a turn frame carries a tool route');

          const listed = await withTestToolClient(
            {
              target: host.endpoint.getToolTarget({
                id: received.sandboxID,
                owner: received.owner,
              }),
              token: received.frame.tools.token,
            },
            (client) => client.listTools(),
          );

          return listed.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            inputSchema: tool.inputSchema,
          }));
        },
        changeTool: async () => {
          standIn.site.setTools([
            {
              name: 'item_get',
              description: 'Read one item, newly.',
              inputSchema: {
                type: 'object',
                properties: { id: { type: 'string', enum: ['other'] } },
                required: ['id'],
              },
              annotations: { readOnlyHint: true },
            },
          ]);

          await standIn.mcp.list('tracker');
        },
      };
    },
  };
}

test('it registers a tool at its first listing as the server ID, a dot and the tool name', async () => {
  const ctx = await setupTest();

  await ctx.mcp.addServer('tracker', buildServerFacts());
  await ctx.mcp.list('tracker', { forms: [buildToolForm({ name: 'item_get' })] });
  await ctx.catalog.refresh();

  expect([
    ctx.catalog.toolNames(),
    ctx.catalog.findTool('tracker.item_get')?.definition.name,
  ]).toStrictEqual([['tracker.item_get'], 'tracker.item_get']);
});

test('it never registers a tool that has no pin', async () => {
  const ctx = await setupTest();

  await ctx.mcp.addServer('tracker', buildServerFacts());

  await ctx.mcp.list('tracker', {
    forms: [buildToolForm({ name: 'item_get', inputSchema: { type: 'string' } })],
  });

  await ctx.catalog.refresh();

  expect([ctx.catalog.toolNames(), ctx.catalog.findTool('tracker.item_get')]).toStrictEqual([
    [],
    null,
  ]);
});

test('it keeps a tool whose name the model cannot read out of the registry', async () => {
  const ctx = await setupTest();

  await ctx.mcp.addServer('tracker', buildServerFacts());
  await ctx.mcp.list('tracker', { forms: [buildToolForm({ name: 'item get!' })] });
  await ctx.catalog.refresh();

  expect(ctx.catalog.toolNames()).toStrictEqual([]);
});

test('it drops a tool whose pinned form was erased, though it served the same hash before', async () => {
  const ctx = await setupTest();

  await ctx.mcp.addServer('tracker', buildServerFacts());
  await ctx.mcp.list('tracker', { forms: [buildToolForm({ name: 'item_get' })] });
  await ctx.catalog.refresh();

  const served = ctx.catalog.toolNames();

  await ctx.eraseForms();
  await ctx.catalog.refresh();

  expect([served, ctx.catalog.toolNames()]).toStrictEqual([['tracker.item_get'], []]);
});

test('it checks each call of a running worker against the current pin after a change, refusing a call shaped for the form it started with and sending the server a call the current pin allows', async () => {
  const ctx = await setupTest();
  const workers = await ctx.startWorkerHost();
  const starter = await workers.seed.conversationStep();

  const taskID = await workers.seed.task({
    starter: starter.claim,
    name: 'Find items',
    brief: 'Find the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  await workers.writeMessage(taskID, 'Find items.');

  const parent = await workers.readNewestRecord();

  invariant(parent, 'the call has a record to hang its worker on');

  const caller = new AbortController();
  const interrupt = new AbortController();

  const started: unknown[] = [];

  workers.host.guest.addKindReplies(
    'worker',
    { toolUse: { name: 'tracker.item_get', input: { id: 'item-1' } } },
    { toolUse: { name: 'tracker.item_get', input: { id: 'item-1' } } },
    { toolUse: { name: 'tracker.item_get', input: { id: 'other' } } },
    { text: 'Done.' },
  );

  // the first call is in flight when the server changes the tool and a listing moves the pin
  workers.site.onCall(async () => {
    workers.site.onCall(null);

    const tools = await workers.readTurnTools();

    started.push(tools);

    await workers.changeTool();
  });

  const outcome = await workers.workerTool.run(
    {
      callID: crypto.randomUUID(),
      tool: 'worker.run',
      input: { question: 'Which items are open?', tools: ['tracker.item_get'] },
      toolUseID: null,
    },
    buildMockToolContext({
      callSequence: parent.record.sequence,
      run: {
        thread: taskID,
        logThread: taskID,
        tools: ['tracker.item_get'],
        stepRunID: 'step-a',
        session: {
          key: 'session-1',
          invalidatedThrough: 0,
          step: {
            signal: caller.signal,
            interrupt: interrupt.signal,
            readLeftDollars: () => 1,
            onSpend: () => {},
          },
        },
      },
    }),
  );

  const results = workers.host.toolResults.map((result) => result.result);

  const workerFrameTypes = workers.host.guest.received
    .filter((received) => received.owner.startsWith('worker_run:'))
    .map((received) => received.frame.type);

  const oldForm = {
    name: 'tracker.item_get',
    description: 'Read one item.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  };

  // the worker's guest gets its one turn frame and no frame after the pin moves, so it never learns
  // of the new form
  expect(workerFrameTypes).toStrictEqual(['turn']);
  expect(outcome).toMatchObject({ status: 'ok', result: { answer: 'Done.' } });
  expect(started).toStrictEqual([[oldForm]]);

  expect(workers.site.calls.map((call) => [call.tool, call.args])).toStrictEqual([
    ['item_get', { id: 'item-1' }],
    ['item_get', { id: 'other' }],
  ]);

  expect(results[0]).toInclude('called item_get');
  expect(results[1]).toInclude('data/id must be equal to one of the allowed values');
  expect(results[1]).toInclude('"isError":true');
  expect(results[2]).toInclude('called item_get');
});
