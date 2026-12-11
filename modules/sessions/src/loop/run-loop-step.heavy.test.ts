import { expect, test } from 'bun:test';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import type { RecordKind } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { bindHarness } from '@heynixie/models';
import { buildMockLoopProfile } from '@heynixie/models/test-utils';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import { createConversationTask } from '@heynixie/tasks/task';
import { buildMockToolDefinition } from '@heynixie/tools/test-utils';
import { startConversationRunner } from '../session/start-conversation-runner';
import { buildMockLoopAnswer } from '../test-utils/build-mock-loop-answer';
import type { ScriptedReply } from '../test-utils/build-scripted-loop-guest';
import { buildScriptedLoopGuest } from '../test-utils/build-scripted-loop-guest';
import { runNextStep } from '../test-utils/run-next-step';
import { startTestSessionHost } from '../test-utils/start-test-session-host';

type Runner = Awaited<ReturnType<typeof startConversationRunner>>;

async function setupTest() {
  const host = await startTestSessionHost({
    tools: [
      buildMockToolDefinition({
        name: 'notes_read',
        run: () => Promise.resolve({ status: 'ok', result: { text: 'Bed 3 holds kale.' } }),
      }),
    ],
  });

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  await createConversationTask(host.context);

  return {
    ...host,
    startRunner: async (replies: readonly ScriptedReply[]) => {
      const scripted = buildScriptedLoopGuest(replies);

      const profile = buildMockLoopProfile({
        model: 'claude-test-1',
        baseURL: 'http://broker.test/anthropic',
        effort: 'medium',
      });

      const runner = await startConversationRunner({
        context: host.context,

        // the loop harness's record, with no window, so no request compacts
        harness: { ...bindHarness(profile), contextWindow: null },
        profile: { profile, credential: buildMockCredentialRef() },
        store: credentials.store,
        sandboxes: host.sandboxes,
        tools: host.endpoint,
        toolNames: ['notes_read'],
        image: 'conversation',
        limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
        command: { argv: ['bun', '/opt/nixie/conversation/src/main.ts'], env: {} },
        getDefinitions: () => ({
          persona: 'You keep the garden log.',
          prompts: {},
          personaHash: 'sha256:persona-test',
          policyHash: 'sha256:policy-test',
        }),
        memory: () => ({
          readPinnedCore: () => Promise.resolve([]),
          readPinnedCoreUse: () => Promise.resolve({ items: 0, tokens: 0, budget: 2000 }),
          readIndex: () => Promise.resolve({ text: '', items: 0, tokens: 0, budget: 0 }),
          readTurnMemory: () => Promise.resolve({ kind: 'none' }),
          readShortIDs: () => Promise.resolve(new Map()),
        }),
        compaction: { summaryTokens: 2000 },
        memorySettings: { ownerName: 'the owner' },
        messaging: {
          directory: [],
          unlisted: [],
          hopLimit: 20,
          ownerName: 'the owner',
          agentName: null,
        },
        log: () => {},
        clearFetchPauses: () => {},
        loop: {
          startGuest: scripted.startGuest,
          unansweredLimit: 3,
          expireAfterMs: 365 * 86_400_000,
        },
      });

      return { scripted, runner };
    },
    writeMessage: (text: string) =>
      writeInboxRecords(host.context, [
        {
          kind: 'owner_message',
          definitions: { snapshotHash: 'sha256:test' },
          thread: 'conversation',
          erasable: { text },
        },
      ]),
    runNextStep: (runner: Runner) => runNextStep(host.context, runner.runStep),
    readKinds: async (kinds: readonly RecordKind[]) => {
      const entries = await readRecords(host.context.log, {
        afterSequence: 0,
        kinds,
        thread: 'conversation',
      });

      return entries.map((entry) => entry.record);
    },
  };
}

test('it runs a call in process, stores its result as input, and ends the turn on the next answer', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: {
        type: 'answer',
        stop: 'calls',
        message: {
          role: 'assistant',
          content: [{ type: 'call', id: 'toolu_1', name: 'notes_read', input: { query: 'bed 3' } }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        usage: {
          uncachedInputTokens: 300,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 20,
        },
      },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  await ctx.writeMessage('What grows in bed 3?');
  await ctx.runNextStep(started.runner);
  await ctx.runNextStep(started.runner);

  const records = await ctx.readKinds([
    'model.request_started',
    'model.message',
    'model.input_added',
    'model.turn_ended',
  ]);

  expect(records.map((record) => [record.kind, record.payload])).toMatchObject([
    ['model.input_added', { source: 'inbox' }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.message', { stop: 'calls', calls: 1 }],
    ['model.input_added', { source: 'tool', callKey: expect.stringMatching(/^\d+:0$/u) }],
    ['model.request_started', { purpose: 'turn' }],
    ['model.message', { stop: 'end', calls: 0 }],
    ['model.turn_ended', { outcome: 'finished', turns: 2 }],
  ]);
});

test('it stores the result of a call in process as the input of the next request', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: {
        type: 'answer',
        stop: 'calls',
        message: {
          role: 'assistant',
          content: [{ type: 'call', id: 'toolu_1', name: 'notes_read', input: { query: 'bed 3' } }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        usage: {
          uncachedInputTokens: 300,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 20,
        },
      },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  await ctx.writeMessage('What grows in bed 3?');
  await ctx.runNextStep(started.runner);
  await ctx.runNextStep(started.runner);

  expect(started.scripted.sent.at(-1)).toMatchObject({
    type: 'request',
    input: {
      messages: [
        { role: 'user' },
        { role: 'user' },
        { role: 'assistant' },
        {
          role: 'result',
          call: 0,
          isError: false,
          content: [{ type: 'text', text: expect.stringContaining('Bed 3 holds kale.') }],
        },
      ],
    },
  });
});

test('it compacts for an overflow after a tool round, with the result in the summary input, and sends the turn on the new transcript with the preamble alone', async () => {
  const ctx = await setupTest();

  const started = await ctx.startRunner([
    {
      kind: 'answer',
      answer: {
        type: 'answer',
        stop: 'calls',
        message: {
          role: 'assistant',
          content: [{ type: 'call', id: 'toolu_1', name: 'notes_read', input: { query: 'bed 3' } }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
        usage: {
          uncachedInputTokens: 300,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          outputTokens: 20,
        },
      },
    },
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('You read the note on bed 3.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Bed 3 holds kale.') },
  ]);

  await ctx.writeMessage('What grows in bed 3?');
  await ctx.runNextStep(started.runner);
  await ctx.runNextStep(started.runner);

  const records = await ctx.readKinds([
    'model.transcript_opened',
    'model.request_started',
    'model.request_ended',
    'model.message',
    'model.input_added',
    'model.session_summarized',
    'model.turn_ended',
  ]);

  expect({
    records: records.map((record) => [record.kind, record.payload]),
    compaction: JSON.stringify(started.scripted.sent.at(2)),
  }).toMatchObject({
    records: [
      ['model.transcript_opened', { reason: 'first' }],
      ['model.input_added', { source: 'inbox' }],
      ['model.request_started', { purpose: 'turn' }],
      ['model.message', { stop: 'calls', calls: 1 }],
      ['model.input_added', { source: 'tool' }],
      ['model.request_started', { purpose: 'turn' }],
      ['model.request_ended', { outcome: 'failed', error: 'overflow' }],
      ['model.request_started', { purpose: 'compaction' }],
      ['model.message', { stop: 'end' }],
      ['model.session_summarized', { trigger: 'overflow' }],
      ['model.transcript_opened', { reason: 'compaction' }],
      ['model.input_added', { source: 'inbox', read: [] }],
      ['model.request_started', { purpose: 'turn' }],
      ['model.message', { stop: 'end' }],
      ['model.turn_ended', { outcome: 'finished', turns: 4 }],
    ],
    compaction: expect.stringContaining('Bed 3 holds kale.'),
  });
});
