import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildProposalCoreDeps } from '@heynixie/api';
import { buildTimeTool } from '@heynixie/connectors/time';
import { buildLogReadImageTool, buildLogReadTool } from '@heynixie/memory';
import { buildPolicyCall, readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildPromptReadTool } from '@heynixie/prompts';
import { buildSkillTools } from '@heynixie/skills';
import { defineTool, deriveJSONSchema } from '@heynixie/tools/definition';
import { buildToolRegistry } from '@heynixie/tools/registry';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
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
    webFetchInput: z.strictObject({ url: z.string().exactOptional() }),
    webFetchOutput: z.looseObject({ text: z.string().exactOptional() }),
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
      webFetch: defineTool({
        name: 'web.fetch',
        description: 'Reads one public page.',
        input: ctx.webFetchInput,
        output: ctx.webFetchOutput,
        declaration: {
          effects: ['fetch'],
          destinations: ['url'],
          amount: null,
          content: [],
          results: { text: 'untrusted' },
        },
        execution: 'direct',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'page' } }),
      }),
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
    'skill.write',
    'skill.edit',
    'skill.retire',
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

  const [opening, , afterPin, , afterUnpin] = nixie.guest.turns;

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
      webFetch: defineTool({
        name: 'web.fetch',
        description: 'Reads one public page.',
        input: ctx.webFetchInput,
        output: ctx.webFetchOutput,
        declaration: {
          effects: ['fetch'],
          destinations: ['url'],
          amount: null,
          content: [],
          results: { text: 'untrusted' },
        },
        execution: 'direct',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'page' } }),
      }),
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
          tools: [],
          model: { model: 'claude-test-1', profile: 'chat-direct' },
        },
      },
    ),
  ).rejects.toThrowWithMessage(Error, 'a tool call ran before the memory store started');
});

test('it allows the time tool, the log reader, each memory tool but export, the 4 memory writes and a write tool under the starter rules', async () => {
  const ctx = await setupTest();

  const registry = buildToolRegistry(
    [
      ...buildConversationTools(
        {
          webFetch: defineTool({
            name: 'web.fetch',
            description: 'Reads one public page.',
            input: ctx.webFetchInput,
            output: ctx.webFetchOutput,
            declaration: {
              effects: ['fetch'],
              destinations: ['url'],
              amount: null,
              content: [],
              results: { text: 'untrusted' },
            },
            execution: 'direct',
            run: () => Promise.resolve({ status: 'ok', result: { text: 'page' } }),
          }),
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
      defineTool({
        name: 'files.write',
        description: 'Writes a file.',
        input: z.strictObject({}),
        output: ctx.webFetchOutput,
        declaration: {
          effects: ['write'],
          destinations: [],
          amount: null,
          content: [],
          results: { text: 'owner_data' },
        },
        execution: 'queued',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'done' } }),
      }),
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
    'allow',
    'allow',
    'allow',
    'allow',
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
      webFetch: defineTool({
        name: 'web.fetch',
        description: 'Reads one public page.',
        input: ctx.webFetchInput,
        output: ctx.webFetchOutput,
        declaration: {
          effects: ['fetch'],
          destinations: ['url'],
          amount: null,
          content: [],
          results: { text: 'untrusted' },
        },
        execution: 'direct',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'page' } }),
      }),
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
    (definition) =>
      [
        definition.name,
        Object.keys(deriveJSONSchema(definition.input, 'input')['properties'] ?? {}),
      ] as const,
  );

  expect(inputs).toSatisfyAll(
    ([, keys]: readonly [string, readonly string[]]) => !keys.includes('actionHash'),
  );
});
