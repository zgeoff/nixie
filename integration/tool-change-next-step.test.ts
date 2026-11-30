import { expect, onTestFinished, test } from 'bun:test';
import { budgetProjections } from '@heynixie/budgets';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import { readRecords } from '@heynixie/log/records';
import { makeToolChangeNotifier, mcpInboxKinds } from '@heynixie/mcp';
import { startStandInMcp } from '@heynixie/mcp/test-utils';
import { modelsConfigSchema, resolveRoleProfile } from '@heynixie/models';
import { sandboxesProjection } from '@heynixie/sandbox';
import type { ReceivedFrame } from '@heynixie/sandbox/test-utils';
import {
  buildRunSettings,
  startConversationRunner,
  startSandboxRunner,
} from '@heynixie/sessions/runner';
import {
  buildSeeder,
  buildStubMemory,
  runNextStep,
  startTestSessionHost,
} from '@heynixie/sessions/test-utils';
import { startWorkerTool } from '@heynixie/sessions/worker';
import { inboxKinds, writeInboxRecords } from '@heynixie/tasks/inbox';
import { readOpenRun } from '@heynixie/tasks/runs';
import { createConversationTask, tasksProjections } from '@heynixie/tasks/task';
import { buildMockToolContext, withTestToolClient } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';

async function setupTest() {
  inboxKinds.set(mcpInboxKinds);

  onTestFinished(() => {
    inboxKinds.set([]);
  });

  const notifier: { notify: ReturnType<typeof makeToolChangeNotifier> | null } = { notify: null };

  const standIn = await startStandInMcp({
    tools: [
      {
        name: 'item_get',
        description: 'Read one item.',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        annotations: { readOnlyHint: true },
      },
    ],
    extraProjections: [...tasksProjections, ...budgetProjections, sandboxesProjection],

    // the first listing pins at sign-in, before the host exists, and that pin tells no task
    onPinMoved: (tx, move) => notifier.notify?.(tx, move) ?? Promise.resolve(),
  });

  await standIn.approveServer();
  await standIn.signIn(standIn.mcp);

  const prices = { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 };

  const models = modelsConfigSchema.parse({
    profiles: {
      'chat-direct': {
        harness: 'agent-sdk',
        base_url: 'https://models.example.test',
        credential: 'deployment:anthropic',
        auth_header: 'x-api-key',
        model: 'claude-test-1',
        effort: 'low',
        prices,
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

  notifier.notify = makeToolChangeNotifier(host.context);

  const runner = await startSandboxRunner({
    context: host.context,
    models,
    credentials,
    sandboxes: host.sandboxes,
    images: { conversation: 'nixie-conversation-0123456789ab' },
    tools: host.endpoint,
    memory: () => buildStubMemory({ pinned: [], pinnedUse: { items: 0, tokens: 0, budget: 2000 } }),
    getDefinitions: () => ({
      persona: 'You are Pip.',
      prompts: {},
      personaHash: 'sha256:persona-test',
      policyHash: 'sha256:policy-test',
    }),
    memorySettings: { rebuildTokens: 30_000, ownerName: 'Robin', agentNames: [] },
    memoryReadTools: ['memory.recall', 'moment.find'],
    compaction: { threshold: 0.8, headsUp: 0.7, summaryTokens: 2000 },
    defaultZone: 'UTC',
    messaging: { directory: [], unlisted: [], hopLimit: 20, ownerName: 'Robin', agentName: null },
    clearFetchPauses: () => {},
    log: () => {},
  });

  host.defer(() => runner.stop());

  const readTools = async (received: ReceivedFrame) => {
    invariant(received.frame.type === 'turn', 'only a turn frame carries a tool route');

    const listed = await withTestToolClient(
      {
        target: host.endpoint.getToolTarget({ id: received.sandboxID, owner: received.owner }),
        token: received.frame.tools.token,
      },
      (client) => client.listTools(),
    );

    return listed.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
    }));
  };

  return {
    ...standIn,
    host,
    runner,
    seed: buildSeeder(host),
    readTools,
    runNextStep: () => runNextStep(host.context, runner.runStep),
    runConversationStep: (conversation: Awaited<ReturnType<typeof startConversationRunner>>) =>
      runNextStep(host.context, conversation.runStep),
    startConversation: async () => {
      const conversation = await startConversationRunner({
        context: host.context,
        profile: {
          profile: resolveRoleProfile(models, 'conversation'),
          credential: buildMockCredentialRef(),
        },
        store: credentials.store,
        sandboxes: host.sandboxes,
        tools: host.endpoint,
        toolNames: ['tracker.item_get'],
        image: 'conversation',
        limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
        command: {
          argv: ['bun', '/opt/nixie/conversation/src/main.ts'],
          env: { HOME: '/home/nixie' },
        },
        getDefinitions: () => ({
          persona: 'You are Pip.',
          prompts: {},
          personaHash: 'sha256:persona-test',
          policyHash: 'sha256:policy-test',
        }),
        memory: () =>
          buildStubMemory({ pinned: [], pinnedUse: { items: 0, tokens: 0, budget: 2000 } }),
        defaultZone: 'Australia/Sydney',
        clearFetchPauses: () => {},
        log: () => {},
      });

      host.defer(() => conversation.stop());

      return conversation;
    },
    writeMessage: (taskID: string, text: string) =>
      writeInboxRecords(host.context, [
        {
          kind: 'owner_message',
          definitions: host.context.definitions(),
          thread: taskID,
          erasable: { text },
        },
      ]),

    // the form of the tool that the guest of the turn now being run reads, as a gate of its reply
    readTurnTools: () => {
      const received = host.guest.received.at(-1);

      invariant(received, 'the turn reached the guest');

      return readTools(received);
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
    dropTool: async () => {
      standIn.site.setTools([]);

      await standIn.mcp.list('tracker');
    },
    readRunID: async (taskID: string) => {
      const run = await readOpenRun(host.context.log.writer.db, taskID);

      return run?.runID ?? null;
    },
    readOpenings: async () => {
      const entries = await readRecords(host.context.log, {
        afterSequence: 0,
        kinds: ['model.session_opened'],
      });

      return entries.map((entry) => entry.record.payload);
    },
    startWorker: async () => {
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
          readCatalog: () => Promise.resolve('<skills></skills>'),
        },
      });

      host.defer(() => worker.stop());

      return worker.buildTool({
        memoryTools: { read: ['memory.recall'], write: ['memory.remember'] },
        conversationTools: ['log.forget'],
        models: [],
      });
    },
  };
}

test('it lists the new form of a changed tool at the next step of a task that holds it, with a note that says so', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  const listed: unknown[] = [];
  const runs: unknown[] = [];

  ctx.host.guest.addKindReplies(
    'worker',
    {
      text: 'Chased.',
      gate: async () => {
        const tools = await ctx.readTurnTools();
        const runID = await ctx.readRunID(taskID);

        listed.push(tools);
        runs.push(runID);
      },
    },
    {
      text: 'Chased again.',
      gate: async () => {
        const tools = await ctx.readTurnTools();
        const runID = await ctx.readRunID(taskID);

        listed.push(tools);
        runs.push(runID);
      },
    },
  );

  await ctx.runNextStep();
  await ctx.changeTool();
  await ctx.writeMessage(taskID, 'Chase them again.');
  await ctx.runNextStep();

  const input = ctx.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

  expect(listed).toStrictEqual([
    [
      {
        name: 'tracker.item_get',
        description: 'Read one item.',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      },
    ],
    [
      {
        name: 'tracker.item_get',
        description: 'Read one item, newly.',
        inputSchema: {
          type: 'object',
          properties: { id: { type: 'string', enum: ['other'] } },
          required: ['id'],
        },
      },
    ],
  ]);

  expect(runs).toStrictEqual([expect.any(String), runs[0]]);

  expect(input.join('\n')).toMatch(
    /tracker\.item_get changed on its server \([0-9a-f]{12} to [0-9a-f]{12}\)\. The tool list holds the new form\./u,
  );
});

test('it tells the next step of a task that holds a dropped tool that the tool is gone, and lists it no more', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  const listed: unknown[] = [];

  ctx.host.guest.addKindReplies(
    'worker',
    { text: 'Chased.' },
    {
      text: 'Chased again.',
      gate: async () => {
        const tools = await ctx.readTurnTools();

        listed.push(tools);
      },
    },
  );

  await ctx.runNextStep();
  await ctx.dropTool();
  await ctx.writeMessage(taskID, 'Chase them again.');
  await ctx.runNextStep();

  const input = ctx.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

  expect(listed).toStrictEqual([[]]);

  expect(input.join('\n')).toMatch(
    /tracker\.item_get is gone \(was [0-9a-f]{12}\): its server no longer lists it\./u,
  );
});

test('it tells the next step of a task that a dropped tool is back when its server lists it again before that step', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  ctx.host.guest.addKindReplies('worker', { text: 'Chased.' }, { text: 'Chased again.' });

  await ctx.runNextStep();
  await ctx.dropTool();

  ctx.site.setTools([
    {
      name: 'item_get',
      description: 'Read one item.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      annotations: { readOnlyHint: true },
    },
  ]);

  await ctx.mcp.list('tracker');
  await ctx.writeMessage(taskID, 'Chase them again.');
  await ctx.runNextStep();

  const input = ctx.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

  expect(input.join('\n')).toMatch(
    /tracker\.item_get is gone[\s\S]*tracker\.item_get is listed again on its server/u,
  );
});

test('it tells the next step of a task about a changed tool that you allowed, and lists the allowed form', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  const listed: unknown[] = [];

  ctx.host.guest.addKindReplies(
    'worker',
    { text: 'Chased.' },
    {
      text: 'Chased again.',
      gate: async () => {
        const tools = await ctx.readTurnTools();

        listed.push(tools);
      },
    },
  );

  await ctx.runNextStep();

  ctx.site.setTools([
    {
      name: 'item_get',
      description: 'Read one item, and who owns it.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, owner: { type: 'string' } },
        required: ['id'],
      },
      annotations: { readOnlyHint: true },
    },
  ]);

  await ctx.mcp.list('tracker');

  const allowed = await ctx.mcp.allow('tracker.item_get');

  invariant(allowed.status === 'proposed', 'the widened tool waits for you');

  await ctx.test.answer(allowed.proposalID, 'approve');
  await ctx.mcp.tools.refresh();
  await ctx.writeMessage(taskID, 'Chase them again.');
  await ctx.runNextStep();

  const input = ctx.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

  expect(listed).toStrictEqual([
    [
      {
        name: 'tracker.item_get',
        description: 'Read one item, and who owns it.',
        inputSchema: {
          type: 'object',
          properties: { id: { type: 'string' }, owner: { type: 'string' } },
          required: ['id'],
        },
      },
    ],
  ]);

  expect(input.join('\n')).toMatch(
    /tracker\.item_get changed on its server \([0-9a-f]{12} to [0-9a-f]{12}\)\. The tool list holds the new form\./u,
  );
});

test('it checks each call of a running worker against the current pin after a change, refusing a call shaped for the form it started with and sending the server a call the current pin allows', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Find items',
    brief: 'Find the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  await ctx.writeMessage(taskID, 'Find items.');

  const [parent] = await readRecords(ctx.host.context.log, {
    afterSequence: 0,
    order: 'newest',
    limit: 1,
  });

  invariant(parent, 'the call has a record to hang its worker on');

  const worker = await ctx.startWorker();

  const caller = new AbortController();
  const interrupt = new AbortController();

  const started: unknown[] = [];

  ctx.host.guest.addKindReplies(
    'worker',
    { toolUse: { name: 'tracker.item_get', input: { id: 'item-1' } } },
    { toolUse: { name: 'tracker.item_get', input: { id: 'item-1' } } },
    { toolUse: { name: 'tracker.item_get', input: { id: 'other' } } },
    {
      text: 'Done.',
      gate: async () => {
        const tools = await ctx.readTurnTools();

        started.push(tools);
      },
    },
  );

  // the first call is in flight when the server changes the tool and a listing moves the pin
  ctx.site.onCall(async () => {
    ctx.site.onCall(null);

    const tools = await ctx.readTurnTools();

    started.push(tools);

    await ctx.changeTool();
  });

  const outcome = await worker.run(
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

  const results = ctx.host.toolResults.map((result) => result.result);

  const workerTurns = ctx.host.guest.received.filter(
    (received) => received.owner.startsWith('worker_run:') && received.frame.type === 'turn',
  );

  const oldForm = {
    name: 'tracker.item_get',
    description: 'Read one item.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  };

  expect(outcome).toMatchObject({ status: 'ok', result: { answer: 'Done.' } });

  expect(started).toStrictEqual([
    [oldForm],
    [
      {
        name: 'tracker.item_get',
        description: 'Read one item, newly.',
        inputSchema: {
          type: 'object',
          properties: { id: { type: 'string', enum: ['other'] } },
          required: ['id'],
        },
      },
    ],
  ]);

  expect(ctx.site.calls.map((call) => call.tool)).toStrictEqual(['item_get', 'item_get']);
  expect(results[0]).toInclude('called item_get');
  expect(results[1]).toInclude('data/id must be equal to one of the allowed values');
  expect(results[1]).toInclude('"isError":true');
  expect(results[2]).toInclude('called item_get');
  expect(workerTurns).toHaveLength(1);
});

// The stub guest stands in for the SDK. The agent-sdk lane drives the real SDK through a resume
// across a tool change, and through the form it holds mid-turn.
test('it keeps the session of the conversation across a tool change, and gives its next turn the new form with the change note', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.host.context);

  const conversation = await ctx.startConversation();

  const listed: unknown[] = [];

  ctx.host.guest.addKindReplies(
    'conversation',
    {
      text: 'Noted.',
      gate: async () => {
        const tools = await ctx.readTurnTools();

        listed.push(tools);
      },
    },
    {
      text: 'Noted again.',
      gate: async () => {
        const tools = await ctx.readTurnTools();

        listed.push(tools);
      },
    },
  );

  await ctx.writeMessage('conversation', 'Look up the tide tables.');
  await ctx.runConversationStep(conversation);
  await ctx.changeTool();

  const [firstSession] = ctx.host.guest
    .collectFilesWithText('Look up the tide tables.')
    .map((path) =>
      path
        .split('/')
        .at(-1)
        ?.replace(/\.jsonl$/u, ''),
    );

  await ctx.writeMessage('conversation', 'And the sunrise?');
  await ctx.runConversationStep(conversation);

  const [first, second] = ctx.host.guest.turns;

  const openings = await ctx.readOpenings();

  expect(listed).toStrictEqual([
    [
      {
        name: 'tracker.item_get',
        description: 'Read one item.',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      },
    ],
    [
      {
        name: 'tracker.item_get',
        description: 'Read one item, newly.',
        inputSchema: {
          type: 'object',
          properties: { id: { type: 'string', enum: ['other'] } },
          required: ['id'],
        },
      },
    ],
  ]);

  expect(openings).toHaveLength(1);
  expect(first?.resume ?? null).toBeNull();
  expect(second?.resume?.sessionID).toBe(firstSession);

  expect(second?.input.map((message) => message.text).join('\n')).toMatch(
    /tracker\.item_get changed on its server \([0-9a-f]{12} to [0-9a-f]{12}\)\. The tool list holds the new form\./u,
  );
});

test('it tells a task that an overridden tool is gone when its server drops it, and listed again when the server returns it', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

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

  await ctx.mcp.list('tracker');

  const listed: unknown[] = [];

  const listTools = {
    gate: async () => {
      const tools = await ctx.readTurnTools();

      listed.push(tools);
    },
  };

  ctx.host.guest.addKindReplies(
    'worker',
    { text: 'Chased.' },
    { text: 'Chased again.', ...listTools },
    { text: 'Chased once more.', ...listTools },
    { text: 'Chased at last.', ...listTools },
  );

  await ctx.runNextStep();
  await ctx.dropTool();
  await ctx.writeMessage(taskID, 'Chase them again.');
  await ctx.runNextStep();

  const goneInput = ctx.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

  ctx.site.setTools([
    {
      name: 'item_get',
      description: 'Read one item.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      annotations: { readOnlyHint: true },
    },
  ]);

  await ctx.mcp.list('tracker');
  await ctx.mcp.tools.refresh();
  await ctx.writeMessage(taskID, 'Chase them once more.');
  await ctx.runNextStep();

  const backInput = ctx.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

  expect([listed.at(0), listed.at(-1)]).toStrictEqual([
    [],
    [
      {
        name: 'tracker.item_get',
        description: 'Read one item.',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      },
    ],
  ]);

  expect(goneInput.join('\n')).toMatch(
    /tracker\.item_get is gone \(was [0-9a-f]{12}\): its server no longer lists it\./u,
  );

  expect(backInput.join('\n')).toMatch(/tracker\.item_get is listed again on its server/u);
});
