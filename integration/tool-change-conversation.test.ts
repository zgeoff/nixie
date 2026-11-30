import { expect, onTestFinished, test } from 'bun:test';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { makeToolChangeNotifier, mcpInboxKinds } from '@heynixie/mcp';
import { modelsConfigSchema, resolveRoleProfile } from '@heynixie/models';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { buildRunSettings, startConversationRunner } from '@heynixie/sessions/runner';
import {
  buildStubMemory,
  buildStubToolEndpoint,
  runNextStep,
  startTestSessionHost,
} from '@heynixie/sessions/test-utils';
import { inboxKinds, writeInboxRecords } from '@heynixie/tasks/inbox';
import { createConversationTask } from '@heynixie/tasks/task';
import { createFakeClock } from '@zgeoff/testing/clock';

async function setupTest() {
  inboxKinds.set(mcpInboxKinds);

  onTestFinished(() => {
    inboxKinds.set([]);
  });

  const models = modelsConfigSchema.parse({
    profiles: {
      'chat-direct': {
        harness: 'agent-sdk',
        base_url: 'https://models.example.test',
        credential: 'deployment:anthropic',
        auth_header: 'x-api-key',
        model: 'claude-test-1',
        effort: 'low',
      },
    },
    roles: { conversation: 'chat-direct', task: 'chat-direct' },
  });

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  const host = await startTestSessionHost({
    clock: createFakeClock({ startMs: Date.parse('2027-03-08T21:15:00.000Z') }),
    runSettings: buildRunSettings({ models, credentials, hopLimit: 20, logger: () => {} }),
  });

  const sandboxes = buildStubSandboxes();
  const tools = buildStubToolEndpoint();

  const runner = await startConversationRunner({
    context: host.context,
    profile: {
      profile: resolveRoleProfile(models, 'conversation'),
      credential: buildMockCredentialRef(),
    },
    store: credentials.store,
    sandboxes: sandboxes.adapter,
    tools: tools.endpoint,
    toolNames: [],
    image: 'conversation',
    limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
    command: { argv: ['bun', '/opt/nixie/conversation/src/main.ts'], env: {} },
    getDefinitions: () => ({
      persona: 'You are Pip.',
      prompts: {},
      personaHash: 'sha256:persona-test',
      policyHash: 'sha256:policy-test',
    }),
    memory: () => buildStubMemory({ pinned: [], pinnedUse: { items: 0, tokens: 0, budget: 2000 } }),
    defaultZone: 'Australia/Sydney',
    clearFetchPauses: () => {},
    log: () => {},
  });

  host.defer(() => runner.stop());

  sandboxes.setGuestScript((turn) => [
    { type: 'read', uuids: turn.input.map((message) => message.uuid) },
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d012',
      text: 'Noted.',
      toolUses: [],
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d011',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d012',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await createConversationTask(host.context);

  const notify = makeToolChangeNotifier(host.context);

  return {
    sandboxes,
    sendMessage: async (text: string) => {
      await writeInboxRecords(host.context, [
        {
          kind: 'owner_message',
          definitions: { snapshotHash: 'sha256:test' },
          thread: 'conversation',
          erasable: { text },
        },
      ]);

      await runNextStep(host.context, runner.runStep);
    },
    changeTool: () =>
      withWriteTransaction(host.context.log.writer, (tx) =>
        notify(tx, {
          tool: 'tracker.item_get',
          fromHash: `sha256:${'a1'.repeat(32)}`,
          toHash: `sha256:${'b2'.repeat(32)}`,
          cause: 'changed',
        }),
      ),
    readOpenings: async () => {
      const entries = await readRecords(host.context.log, {
        afterSequence: 0,
        kinds: ['model.session_opened'],
      });

      return entries.map((entry) => entry.record.payload);
    },
  };
}

test('it keeps the session of the conversation across a tool change, and gives the next turn the change note', async () => {
  const ctx = await setupTest();

  await ctx.sendMessage('Look up the tide tables.');
  await ctx.changeTool();
  await ctx.sendMessage('And the sunrise?');

  const [first, second] = ctx.sandboxes.turns;

  const openings = await ctx.readOpenings();

  expect(openings).toMatchObject([{ kind: 'first' }]);
  expect(first?.resume ?? null).toBeNull();
  expect(second?.resume?.sessionID).toBe('7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d011');

  expect(second?.input.map((message) => message.text).join('\n')).toContain(
    'tracker.item_get changed on its server (a1a1a1a1a1a1 to b2b2b2b2b2b2). The tool list holds the new form.',
  );
});
