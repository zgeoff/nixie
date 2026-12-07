import { expect, onTestFinished, test } from 'bun:test';
import { budgetProjections } from '@heynixie/budgets';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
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
import { inboxKinds, readInbox, writeInboxRecords } from '@heynixie/tasks/inbox';
import { readOpenRun } from '@heynixie/tasks/runs';
import { claimTask, createConversationTask, tasksProjections } from '@heynixie/tasks/task';
import {
  buildTaskSeeder,
  seedDefinitionTask,
  seedOpenDefinitionRun,
  startTestTasks,
} from '@heynixie/tasks/test-utils';
import { withTestToolClient } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { startStandInMcp } from '../test-utils/start-stand-in-mcp';
import type { OnPinMoved, PinMove } from '../types';
import { makeToolChangeNotifier } from './make-tool-change-notifier';
import { mcpInboxKinds } from './mcp-inbox-kinds';

async function setupTest() {
  inboxKinds.set(mcpInboxKinds);

  onTestFinished(() => {
    inboxKinds.set([]);
  });

  const tasks = await startTestTasks();

  const notify = makeToolChangeNotifier(tasks.context);
  const seed = buildTaskSeeder({ context: tasks.context });

  return {
    ...tasks,
    seed,
    startRun: async (definitionID: string, tools: readonly string[]) => {
      const hash = `${definitionID}-hash`;

      const taskID = await seedDefinitionTask(tasks, {
        definitionID,
        definitionHash: hash,
        version: { tools },
      });

      await seedOpenDefinitionRun(tasks.context, { taskID, definitionID, definitionHash: hash });

      return taskID;
    },
    move: (move: PinMove) => withWriteTransaction(tasks.writer, (tx) => notify(tx, move)),
    changedForm: {
      tool: 'tracker.item_get',
      fromHash: 'old',
      toHash: 'new',
      cause: 'changed',
    } satisfies PinMove,
    readNotes: async () => {
      const records = await readRecords(tasks.context.log, {
        afterSequence: 0,
        kinds: ['tool_changed'],
      });

      return records.map((entry) => [entry.record.thread, entry.record.payload]);
    },

    // A proxy over a stand-in server, wired to a session host whose sandbox runner runs each task's
    // next step, with the notifier as the proxy's pin-move callback.
    startSessions: async () => {
      const notifier: { notify: OnPinMoved | null } = { notify: null };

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

        // the first listing pins at sign-in, before the host exists, and that pin tells no task
        onPinMoved: (tx, move) => notifier.notify?.(tx, move) ?? Promise.resolve(),
      });

      await standIn.approveServer();
      await standIn.signIn(standIn.mcp);

      const prices = {
        input: 3,
        cache_write: 3.75,
        cache_write_1h: 6,
        cached_input: 0.3,
        output: 15,
      };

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
        memory: () =>
          buildStubMemory({ pinned: [], pinnedUse: { items: 0, tokens: 0, budget: 2000 } }),
        getDefinitions: () => ({
          persona: 'You are Pip.',
          prompts: {},
          personaHash: 'sha256:persona-test',
          policyHash: 'sha256:policy-test',
        }),
        memorySettings: { rebuildTokens: 30_000, ownerName: 'Robin', agentNames: [] },
        memoryReadTools: ['memory.recall', 'moment.find'],
        skillMountTools: [],
        skillMountToolsOff: [],
        compaction: { threshold: 0.8, headsUp: 0.7, summaryTokens: 2000 },
        defaultZone: 'UTC',
        messaging: {
          directory: [],
          unlisted: [],
          hopLimit: 20,
          ownerName: 'Robin',
          agentName: null,
        },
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
        seed: buildSeeder(host),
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
            memorySettings: { ownerName: 'the owner' },
            messaging: {
              directory: [],
              unlisted: [],
              hopLimit: 20,
              ownerName: 'the owner',
              agentName: null,
            },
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
      };
    },
  };
}

test('it leaves the change note in the conversation and in each task whose run holds the tool', async () => {
  const ctx = await setupTest();
  const chase = await ctx.startRun('chase-items', ['tracker.*']);

  await ctx.startRun('water-plants', ['notes_read']);
  await ctx.move(ctx.changedForm);

  const payload = { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new' };

  const notes = await ctx.readNotes();

  expect(notes).toStrictEqual([
    ['conversation', payload],
    [chase, payload],
  ]);
});

test('it leaves a note for a pin that you allowed', async () => {
  const ctx = await setupTest();
  const chase = await ctx.startRun('chase-items', ['tracker.item_get']);

  await ctx.move({ ...ctx.changedForm, cause: 'allowed' });

  const notes = await ctx.readNotes();

  const payload = { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new' };

  expect(notes).toStrictEqual([
    ['conversation', payload],
    [chase, payload],
  ]);
});

test('it leaves a dropped tool note in the inbox of a waiting task, and the task stays waiting with nothing to claim', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const waiting = await ctx.seed.waitingTask({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  await ctx.move({ tool: 'tracker.item_get', fromHash: 'old', toHash: null, cause: 'dropped' });

  const inbox = await readInbox(ctx.context, waiting);

  const claim = await claimTask(ctx.context, {
    holder: 'runner-a',
    leaseMs: 60_000,
    taskID: waiting,
  });

  expect(inbox.map((record) => [record.kind, record.payload])).toStrictEqual([
    ['tool_changed', { tool: 'tracker.item_get', fromHash: 'old', toHash: null }],
  ]);

  expect(claim).toBeNull();
});

test('it leaves no note in a done task', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.doneTask({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  await ctx.move(ctx.changedForm);

  const notes = await ctx.readNotes();

  expect(notes).toStrictEqual([
    ['conversation', { tool: 'tracker.item_get', fromHash: 'old', toHash: 'new' }],
  ]);
});

test('it lists the new form of a changed tool at the next step of a task that holds it, with a note that says so', async () => {
  const ctx = await setupTest();
  const sessions = await ctx.startSessions();
  const starter = await sessions.seed.conversationStep();

  const taskID = await sessions.seed.task({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  const listed: unknown[] = [];
  const runs: unknown[] = [];

  sessions.host.guest.addKindReplies(
    'worker',
    {
      text: 'Chased.',
      gate: async () => {
        const tools = await sessions.readTurnTools();
        const runID = await sessions.readRunID(taskID);

        listed.push(tools);
        runs.push(runID);
      },
    },
    {
      text: 'Chased again.',
      gate: async () => {
        const tools = await sessions.readTurnTools();
        const runID = await sessions.readRunID(taskID);

        listed.push(tools);
        runs.push(runID);
      },
    },
  );

  await sessions.runNextStep();
  await sessions.changeTool();
  await sessions.writeMessage(taskID, 'Chase them again.');
  await sessions.runNextStep();

  const input = sessions.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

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
  const sessions = await ctx.startSessions();
  const starter = await sessions.seed.conversationStep();

  const taskID = await sessions.seed.task({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  const listed: unknown[] = [];

  sessions.host.guest.addKindReplies(
    'worker',
    { text: 'Chased.' },
    {
      text: 'Chased again.',
      gate: async () => {
        const tools = await sessions.readTurnTools();

        listed.push(tools);
      },
    },
  );

  await sessions.runNextStep();
  await sessions.dropTool();
  await sessions.writeMessage(taskID, 'Chase them again.');
  await sessions.runNextStep();

  const input = sessions.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

  expect(listed).toStrictEqual([[]]);

  expect(input.join('\n')).toMatch(
    /tracker\.item_get is gone \(was [0-9a-f]{12}\): its server no longer lists it\./u,
  );
});

test('it tells the next step of a task that a dropped tool is back when its server lists it again before that step', async () => {
  const ctx = await setupTest();
  const sessions = await ctx.startSessions();
  const starter = await sessions.seed.conversationStep();

  const taskID = await sessions.seed.task({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  sessions.host.guest.addKindReplies('worker', { text: 'Chased.' }, { text: 'Chased again.' });

  await sessions.runNextStep();
  await sessions.dropTool();

  sessions.site.setTools([
    {
      name: 'item_get',
      description: 'Read one item.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      annotations: { readOnlyHint: true },
    },
  ]);

  await sessions.mcp.list('tracker');
  await sessions.writeMessage(taskID, 'Chase them again.');
  await sessions.runNextStep();

  const input = sessions.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

  expect(input.join('\n')).toMatch(
    /tracker\.item_get is gone[\s\S]*tracker\.item_get is listed again on its server/u,
  );
});

test('it tells the next step of a task about a changed tool that you allowed, and lists the allowed form', async () => {
  const ctx = await setupTest();
  const sessions = await ctx.startSessions();
  const starter = await sessions.seed.conversationStep();

  const taskID = await sessions.seed.task({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  const listed: unknown[] = [];

  sessions.host.guest.addKindReplies(
    'worker',
    { text: 'Chased.' },
    {
      text: 'Chased again.',
      gate: async () => {
        const tools = await sessions.readTurnTools();

        listed.push(tools);
      },
    },
  );

  await sessions.runNextStep();

  sessions.site.setTools([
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

  await sessions.mcp.list('tracker');

  const allowed = await sessions.mcp.allow('tracker.item_get');

  invariant(allowed.status === 'proposed', 'the widened tool waits for you');

  await sessions.test.answer(allowed.proposalID, 'approve');
  await sessions.mcp.tools.refresh();
  await sessions.writeMessage(taskID, 'Chase them again.');
  await sessions.runNextStep();

  const input = sessions.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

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

// The stub guest stands in for the SDK. The agent-sdk lane drives the real SDK through a resume
// across a tool change, and through the form it holds mid-turn.
test('it keeps the session of the conversation across a tool change, and gives its next turn the new form with the change note', async () => {
  const ctx = await setupTest();
  const sessions = await ctx.startSessions();

  await createConversationTask(sessions.host.context);

  const conversation = await sessions.startConversation();

  const listed: unknown[] = [];

  sessions.host.guest.addKindReplies(
    'conversation',
    {
      text: 'Noted.',
      gate: async () => {
        const tools = await sessions.readTurnTools();

        listed.push(tools);
      },
    },
    {
      text: 'Noted again.',
      gate: async () => {
        const tools = await sessions.readTurnTools();

        listed.push(tools);
      },
    },
  );

  await sessions.writeMessage('conversation', 'Look up the tide tables.');
  await sessions.runConversationStep(conversation);
  await sessions.changeTool();

  const [firstSession] = sessions.host.guest
    .collectFilesWithText('Look up the tide tables.')
    .map((path) =>
      path
        .split('/')
        .at(-1)
        ?.replace(/\.jsonl$/u, ''),
    );

  await sessions.writeMessage('conversation', 'And the sunrise?');
  await sessions.runConversationStep(conversation);

  const [first, second] = sessions.host.guest.turns;

  const openings = await sessions.readOpenings();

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
  const sessions = await ctx.startSessions();
  const starter = await sessions.seed.conversationStep();

  const taskID = await sessions.seed.task({
    starter: starter.claim,
    name: 'Chase items',
    brief: 'Chase the open items.',
    options: { tools: ['tracker.item_get'] },
  });

  sessions.setOverrides({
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

  await sessions.mcp.list('tracker');

  const listed: unknown[] = [];

  const listTools = {
    gate: async () => {
      const tools = await sessions.readTurnTools();

      listed.push(tools);
    },
  };

  sessions.host.guest.addKindReplies(
    'worker',
    { text: 'Chased.' },
    { text: 'Chased again.', ...listTools },
    { text: 'Chased once more.', ...listTools },
    { text: 'Chased at last.', ...listTools },
  );

  await sessions.runNextStep();
  await sessions.dropTool();
  await sessions.writeMessage(taskID, 'Chase them again.');
  await sessions.runNextStep();

  const goneInput = sessions.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

  sessions.site.setTools([
    {
      name: 'item_get',
      description: 'Read one item.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      annotations: { readOnlyHint: true },
    },
  ]);

  await sessions.mcp.list('tracker');
  await sessions.mcp.tools.refresh();
  await sessions.writeMessage(taskID, 'Chase them once more.');
  await sessions.runNextStep();

  const backInput = sessions.host.guest.turns.at(-1)?.input.map((message) => message.text) ?? [];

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
