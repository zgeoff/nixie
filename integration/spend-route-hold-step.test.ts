import { expect, onTestFinished, test } from 'bun:test';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import { createPlanLoginsHolder, modelsConfigSchema, resolveRoleProfile } from '@heynixie/models';
import { buildStubModelMeter, buildTrippedGatewayStatus } from '@heynixie/models/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { startConversationRunner } from '@heynixie/sessions/runner';
import {
  buildStubMemory,
  buildStubToolEndpoint,
  runNextStep,
  startTestSessionHost,
} from '@heynixie/sessions/test-utils';
import { buildTurnStop, spendHoldSource, spendProjections } from '@heynixie/spend';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import { createConversationTask, holdSources } from '@heynixie/tasks/task';
import { createFakeClock } from '@zgeoff/testing/clock';

async function setupTest() {
  holdSources.set([spendHoldSource]);

  onTestFinished(() => {
    holdSources.set([]);
  });

  const clock = createFakeClock({ startMs: Date.parse('2026-11-13T09:00:00.000Z') });

  const models = modelsConfigSchema.parse({
    profiles: {
      plan: {
        harness: 'agent-sdk',
        base_url: 'https://models.example.test',
        credential: 'deployment:anthropic',
        auth_header: 'x-api-key',
        model: 'claude-test-1',
        effort: 'low',
      },
    },
    roles: { conversation: 'plan', task: 'plan' },
  });

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  const host = await startTestSessionHost({ clock, projections: spendProjections });

  const sandboxes = buildStubSandboxes();
  const tools = buildStubToolEndpoint();
  const memory = buildStubMemory({ pinned: [], pinnedUse: { items: 0, tokens: 0, budget: 2000 } });
  const gateway = buildStubModelMeter();

  const stop = buildTurnStop({
    gateway,
    log: host.context.log,
    clock,
    zone: 'UTC',
    limits: { dayTurns: 1000, dayTurnCap: 2000, monthTurns: 20_000 },
    definitions: host.context.definitions,
    planLogins: createPlanLoginsHolder(),
  });

  return {
    ...host,
    sandboxes,
    gateway,
    stop,
    startRunner: () =>
      startConversationRunner({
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
          persona: 'You are nixie.',
          prompts: {},
          personaHash: 'sha256:persona-test',
          policyHash: 'sha256:policy-test',
        }),
        memory: () => memory,
        clearFetchPauses: () => {},
        log: () => {},
        spend: stop,
      }),
  };
}

test('it holds a step on a route whose stop the spend module wrote, and runs no turn', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  ctx.gateway.readStatus.mockResolvedValue({ kind: 'ok', value: buildTrippedGatewayStatus() });

  await ctx.stop.holdOnRefusal({
    taskID: 'another-task',
    route: 'plan',
    sandboxName: 'sandbox-a',
    startedAtMs: 0,
  });

  ctx.sandboxes.setGuestScript((turn) => [
    { type: 'read', uuids: turn.input.map((message) => message.uuid) },
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      text: 'The gauge reads 3.2 m.',
      toolUses: [],
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  const runner = await ctx.startRunner();

  ctx.defer(() => runner.stop());

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'What does the tide gauge read?' },
    },
  ]);

  await runNextStep(ctx.context, runner.runStep);

  expect(ctx.sandboxes.turns).toStrictEqual([]);
});
