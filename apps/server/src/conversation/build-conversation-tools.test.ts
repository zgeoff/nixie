import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildProposalCoreDeps } from '@heynixie/api';
import { buildTimeTool } from '@heynixie/connectors/time';
import { buildLogReadImageTool, buildLogReadTool } from '@heynixie/memory';
import { network } from '@heynixie/mock-server';
import { buildPolicyCall, readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildPromptReadTool } from '@heynixie/prompts';
import { buildSkillTools } from '@heynixie/skills';
import { waitForCondition } from '@heynixie/testing';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createApprovedItems } from '../test-utils/create-approved-items';
import { createTestClient } from '../test-utils/create-test-client';
import { runHostCommand } from '../test-utils/run-host-command';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { startTestLog } from '../test-utils/start-test-log';
import { buildConversationTools } from './build-conversation-tools';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-conversation-tools-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const log = await startTestLog(dataDir);

  stack.defer(() => log.writer.stop());

  return {
    log,
    proposals: {
      log,
      clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
      readMemory: () => null,
      readTaskNames: () => Promise.resolve(new Map<string, string>()),
      readCore: () =>
        buildProposalCoreDeps(
          {
            log,
            clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
            definitions: () => ({ snapshotHash: 'sha256:test' }),
          },
          { readMemory: () => null, runInForceSeed: () => Promise.resolve() },
        ),
    },
    logReaders: [
      buildLogReadTool(log, () => Promise.resolve(new Map()), null),
      buildLogReadImageTool(log),
    ],
  };
}

test('it lists the web fetch tool, the time tool, the log readers, the skill tools, the prompt reader and the 16 memory and proposal tools', async () => {
  const ctx = await setupTest();

  const definitions = buildConversationTools(
    {
      webFetch: {
        name: 'web.fetch',
        description: 'Reads one public page.',
        input: {
          type: 'object',
          properties: { url: { type: 'string' } },
          additionalProperties: false,
        },
        output: { type: 'object', properties: { text: { type: 'string' } } },
        declaration: {
          effects: ['fetch'],
          destinations: ['url'],
          amount: null,
          content: [],
          results: { text: 'untrusted' },
        },
        execution: 'direct',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'page' } }),
      },
      time: buildTimeTool({
        clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
        findTimeZone: () => Promise.resolve(null),
        defaultZone: 'Australia/Sydney',
      }),
      logReaders: ctx.logReaders,
      skills: buildSkillTools({
        log: ctx.log,
        clock: createFakeClock({ startMs: 0 }),
        readInForce: () => null,
        runInForceSeed: () => Promise.resolve(),
        refreshDefinitions: () => Promise.resolve(null),
        readSkillList: () => [],
      }),
      prompts: [buildPromptReadTool({ readInForce: () => null })],
      tasks: [],
    },
    {
      readStore: () => null,
      clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
      ownerName: 'the owner',
      defaultZone: 'Australia/Sydney',
      proposals: ctx.proposals,
    },
  );

  expect(definitions.map((definition) => definition.name)).toStrictEqual([
    'web.fetch',
    'time.now',
    'log.read',
    'log.read_image',
    'skill.read',
    'skill.reload',
    'skill.reload_all',
    'skill.write',
    'prompt.read',
    'memory.recall',
    'memory.list_unused',
    'memory.remember',
    'memory.edit',
    'memory.retire',
    'memory.pin',
    'memory.unpin',
    'memory.retopic',
    'memory.set_fold',
    'memory.export',
    'moment.keep',
    'moment.edit',
    'moment.link',
    'moment.retire',
    'moment.find',
    'moment.read',
    'proposal.list_pending',
    'proposal.withdraw',
  ]);
});

test("it unpins an item through memory.unpin at once, and the next turn's change note names it with the core's count and tokens", async () => {
  const nixie = await startInProcessNixie();
  const api = await createTestClient(nixie);
  const [item] = await createApprovedItems(nixie, api.client, ['Runs a book club on Tuesdays']);

  await runHostCommand(nixie.configPath, ['memory-pin', item.itemID]);

  const shown = await api.client.memory.readItem({ itemID: item.itemID });
  const pinned = await api.client.memory.readPinnedCore();

  nixie.guest.addReplies(
    { text: 'Morning.' },
    { toolUse: { name: 'memory.unpin', input: { itemID: shown.shortID } } },
    { text: 'Unpinned it.' },
    { text: 'Sure.' },
  );

  await sendClientMessage(api.client, { text: 'Morning!' }, 'Morning.');

  await sendClientMessage(
    api.client,
    { text: 'Take the book club out of the core.' },
    'Unpinned it.',
  );

  await sendClientMessage(api.client, { text: 'Thanks.' }, 'Sure.');

  const core = await api.client.memory.readPinnedCore();

  const [opening, afterPin, , afterUnpin] = nixie.guest.turns;

  expect(core.items).toStrictEqual([]);

  expect(opening?.input).toMatchObject([
    {
      text: expect.toInclude(
        `- Pinned memory: 0 items\n- Pinned memory tokens: 0 of ${String(pinned.budget)}`,
      ),
    },
  ]);

  expect(afterPin?.input).toMatchObject([
    {
      text: expect.toInclude(
        `Pinned memory now: 1 item, ${String(pinned.tokens)} of ${String(pinned.budget)} tokens.`,
      ),
    },
  ]);

  expect(afterUnpin?.input).toMatchObject([
    {
      text: expect.toInclude(
        `- Unpinned [${shown.shortID}]\nPinned memory now: 0 items, 0 of ${String(pinned.budget)} tokens.`,
      ),
    },
  ]);
});

test('it fails a memory call that runs before the memory store starts', async () => {
  const ctx = await setupTest();

  const definitions = buildConversationTools(
    {
      webFetch: {
        name: 'web.fetch',
        description: 'Reads one public page.',
        input: {
          type: 'object',
          properties: { url: { type: 'string' } },
          additionalProperties: false,
        },
        output: { type: 'object', properties: { text: { type: 'string' } } },
        declaration: {
          effects: ['fetch'],
          destinations: ['url'],
          amount: null,
          content: [],
          results: { text: 'untrusted' },
        },
        execution: 'direct',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'page' } }),
      },
      time: buildTimeTool({
        clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
        findTimeZone: () => Promise.resolve(null),
        defaultZone: 'Australia/Sydney',
      }),
      logReaders: ctx.logReaders,
      skills: [],
      prompts: [],
      tasks: [],
    },
    {
      readStore: () => null,
      clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
      ownerName: 'the owner',
      defaultZone: 'Australia/Sydney',
      proposals: ctx.proposals,
    },
  );

  const recall = definitions.find((definition) => definition.name === 'memory.recall');

  expect(
    recall?.run(
      { callID: 'call-1', tool: 'memory.recall', input: {}, toolUseID: null },
      {
        callSequence: 1,
        run: {
          runID: 'run-1',
          thread: 'conversation',
          logThread: 'conversation',
          tools: [],
          model: { model: 'claude-test-1', profile: 'chat-direct' },
        },
      },
    ),
  ).rejects.toThrowWithMessage(Error, 'a tool call ran before the memory store started');
});

test('it allows the time tool, the log reader and each memory tool but export and the 4 memory writes, which it leaves to the memory gate, and the starter rules allow a write tool', async () => {
  const ctx = await setupTest();

  const registry = buildToolRegistry(
    [
      ...buildConversationTools(
        {
          webFetch: {
            name: 'web.fetch',
            description: 'Reads one public page.',
            input: {
              type: 'object',
              properties: { url: { type: 'string' } },
              additionalProperties: false,
            },
            output: { type: 'object', properties: { text: { type: 'string' } } },
            declaration: {
              effects: ['fetch'],
              destinations: ['url'],
              amount: null,
              content: [],
              results: { text: 'untrusted' },
            },
            execution: 'direct',
            run: () => Promise.resolve({ status: 'ok', result: { text: 'page' } }),
          },
          time: buildTimeTool({
            clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
            findTimeZone: () => Promise.resolve(null),
            defaultZone: 'Australia/Sydney',
          }),
          logReaders: ctx.logReaders,
          skills: [],
          prompts: [],
          tasks: [],
        },
        {
          readStore: () => null,
          clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
          ownerName: 'the owner',
          defaultZone: 'Australia/Sydney',
          proposals: ctx.proposals,
        },
      ),
      {
        name: 'files.write',
        description: 'Writes a file.',
        input: { type: 'object', properties: {}, additionalProperties: false },
        output: { type: 'object', properties: { text: { type: 'string' } } },
        declaration: {
          effects: ['write'],
          destinations: [],
          amount: null,
          content: [],
          results: { text: 'owner_data' },
        },
        execution: 'queued',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'done' } }),
      },
    ],
    testToolTextValues,
  );

  const decide = readStarterDecisionPoint(
    (name) => registry.findTool(name)?.definition.declaration ?? null,
  );

  const readTools = [
    'time.now',
    'log.read',
    'log.read_image',
    'memory.recall',
    'memory.list_unused',
    'proposal.list_pending',
    'memory.remember',
    'memory.edit',
    'memory.retire',
    'memory.pin',
    'memory.unpin',
  ];

  const toolList = ['web.fetch', ...readTools, 'files.write'];

  const decided = await Promise.all(
    readTools.map((tool) => decide(buildPolicyCall({ tool, toolList }))),
  );

  expect(decided.map((entry) => entry.decision.outcome)).toStrictEqual([
    'allow',
    'allow',
    'allow',
    'allow',
    'allow',
    'allow',
    'gate',
    'gate',
    'gate',
    'gate',
    'allow',
  ]);

  const written = await decide(buildPolicyCall({ tool: 'files.write', toolList }));

  expect(written).toMatchObject({
    decision: { outcome: 'allow', stage: 7, rule: { id: 'allow-service-writes' } },
  });
});

test('it offers no tool that takes an action hash, which only the owner approves with', async () => {
  const ctx = await setupTest();

  const definitions = buildConversationTools(
    {
      webFetch: {
        name: 'web.fetch',
        description: 'Reads one public page.',
        input: {
          type: 'object',
          properties: { url: { type: 'string' } },
          additionalProperties: false,
        },
        output: { type: 'object', properties: { text: { type: 'string' } } },
        declaration: {
          effects: ['fetch'],
          destinations: ['url'],
          amount: null,
          content: [],
          results: { text: 'untrusted' },
        },
        execution: 'direct',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'page' } }),
      },
      time: buildTimeTool({
        clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
        findTimeZone: () => Promise.resolve(null),
        defaultZone: 'Australia/Sydney',
      }),
      logReaders: ctx.logReaders,
      skills: [],
      prompts: [],
      tasks: [],
    },
    {
      readStore: () => null,
      clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
      ownerName: 'the owner',
      defaultZone: 'Australia/Sydney',
      proposals: ctx.proposals,
    },
  );

  const inputs = definitions.map(
    (definition) => [definition.name, Object.keys(definition.input['properties'] ?? {})] as const,
  );

  expect(inputs).toSatisfyAll(
    ([, keys]: readonly [string, readonly string[]]) => !keys.includes('actionHash'),
  );
});

test('it asks about a model call to memory.export under the starter rules, so nothing exports', async () => {
  const ctx = await setupTest();

  const registry = buildToolRegistry(
    buildConversationTools(
      {
        webFetch: {
          name: 'web.fetch',
          description: 'Reads one public page.',
          input: {
            type: 'object',
            properties: { url: { type: 'string' } },
            additionalProperties: false,
          },
          output: { type: 'object', properties: { text: { type: 'string' } } },
          declaration: {
            effects: ['fetch'],
            destinations: ['url'],
            amount: null,
            content: [],
            results: { text: 'untrusted' },
          },
          execution: 'direct',
          run: () => Promise.resolve({ status: 'ok', result: { text: 'page' } }),
        },
        time: buildTimeTool({
          clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
          findTimeZone: () => Promise.resolve(null),
          defaultZone: 'Australia/Sydney',
        }),
        logReaders: ctx.logReaders,
        skills: [],
        prompts: [],
        tasks: [],
      },
      {
        readStore: () => null,
        clock: { now: () => Date.parse('2026-10-13T22:30:15.000Z') },
        ownerName: 'the owner',
        defaultZone: 'Australia/Sydney',
        proposals: ctx.proposals,
      },
    ),
    testToolTextValues,
  );

  const result = await runToolCall(
    { tool: 'memory.export', input: {}, toolUseID: 'toolu_1' },
    {
      runID: 'run-1',
      thread: 'conversation',
      logThread: 'conversation',
      tools: ['memory.export'],
      model: { model: 'claude-test-1', profile: 'chat-direct' },
    },
    {
      registry,
      decide: readStarterDecisionPoint(
        (name) => registry.findTool(name)?.definition.declaration ?? null,
      ),
      log: ctx.log,
      definitions: () => ({ snapshotHash: 'sha256:test' }),

      queue: {
        enqueue: () => Promise.reject(new Error('a denied call reached the queue')),
        readOpenRepeat: () => Promise.resolve(null),
        readOpenAsk: () => Promise.resolve(null),
        waitForOutcome: () => Promise.resolve(null),
      },
      queuedWaitMs: 1000,
    },
  );

  expect(result).toStrictEqual({
    content: [
      {
        type: 'text',
        text: expect.stringMatching(
          /^Waiting for approval as `[a-z0-9]{10}`\. You can keep working; you will hear the answer in your inbox\. Held by the rule `ask-exports`, which asks for calls with the effects export; an ask rule outranks any allow rule that also matches\.$/u,
        ),
      },
    ],
    isError: false,
  });
});

test.if(process.env['UPDATE_START_TOOLS_SNAPSHOT'] === '1')(
  'it rewrites the start tools snapshot when UPDATE_START_TOOLS_SNAPSHOT is 1',
  async () => {
    const snapshotPath = join(
      import.meta.dir,
      '../../../../guests/conversation/evals/sdk-contract/start-tools.snapshot.json',
    );

    // the coding runner reads its sessions from the gateway as nixie starts; a refusal leaves the tools
    network.use(
      http.post('https://atc.example.test/rpc/*', () =>
        HttpResponse.json({ error: 'refused' }, { status: 500 }),
      ),
    );

    const nixie = await startInProcessNixie({
      extraConfig: [
        'coding:',
        '  atc:',
        '    url: https://atc.example.test',
        '    principal: service:nixie',
        '    token: deployment:atc_token',
        '    targets:',
        '      - { daemon: cloud, target: cloud }',
        '    defaultTarget: cloud/cloud',
      ],
      extraSecrets: ['connector_credentials:', '  atc_token: atcs_token-value'],
    });

    const api = await createTestClient(nixie);

    const gate = Promise.withResolvers<void>();

    nixie.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

    await api.client.conversation.send({
      clientMessageId: crypto.randomUUID(),
      spans: [],
      text: 'Hi.',
      thread: 'conversation',
    });

    await waitForCondition(() => nixie.guest.turns.length === 1);

    const [received] = nixie.guest.received;

    invariant(received, 'the conversation turn reached the guest');

    const inputSchema = z.looseObject({ type: z.string() });

    const toolsSchema = z.array(
      z.looseObject({ name: z.string(), description: z.string().optional(), inputSchema }),
    );

    const listed = await nixie.readTools(received);

    gate.resolve();

    const startTools = toolsSchema
      .parse(listed)
      .filter((tool) => ['task.start', 'coding.start'].includes(tool.name));

    expect(startTools.map((tool) => tool.name)).toStrictEqual(['task.start', 'coding.start']);

    await Bun.write(snapshotPath, `${JSON.stringify(startTools, null, 2)}\n`);
  },
);

test('it lists task.start and coding.start as the committed snapshot of the start tools says', async () => {
  const snapshotPath = join(
    import.meta.dir,
    '../../../../guests/conversation/evals/sdk-contract/start-tools.snapshot.json',
  );

  // the coding runner reads its sessions from the gateway as nixie starts; a refusal leaves the tools
  network.use(
    http.post('https://atc.example.test/rpc/*', () =>
      HttpResponse.json({ error: 'refused' }, { status: 500 }),
    ),
  );

  const nixie = await startInProcessNixie({
    extraConfig: [
      'coding:',
      '  atc:',
      '    url: https://atc.example.test',
      '    principal: service:nixie',
      '    token: deployment:atc_token',
      '    targets:',
      '      - { daemon: cloud, target: cloud }',
      '    defaultTarget: cloud/cloud',
    ],
    extraSecrets: ['connector_credentials:', '  atc_token: atcs_token-value'],
  });

  const api = await createTestClient(nixie);

  const gate = Promise.withResolvers<void>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const [received] = nixie.guest.received;

  invariant(received, 'the conversation turn reached the guest');

  const inputSchema = z.looseObject({ type: z.string() });

  const toolsSchema = z.array(
    z.looseObject({ name: z.string(), description: z.string().optional(), inputSchema }),
  );

  const listed: unknown = await nixie.readTools(received);

  gate.resolve();

  const snapshotJSON: unknown = await Bun.file(snapshotPath).json();

  const snapshot = toolsSchema.parse(snapshotJSON);

  const startTools = toolsSchema
    .parse(listed)
    .filter((tool) => ['task.start', 'coding.start'].includes(tool.name));

  expect(
    startTools,
    `the start tools changed. Run UPDATE_START_TOOLS_SNAPSHOT=1 bun run test apps/server/src/conversation/build-conversation-tools.test.ts to rewrite ${snapshotPath}, then run the start-tools suite of the SDK contract.`,
  ).toStrictEqual(snapshot);
});
