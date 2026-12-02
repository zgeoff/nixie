import { expect, test } from 'bun:test';
import type { FileCredentialRef } from '@heynixie/credentials';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import { resolveRoleProfile } from '@heynixie/models';
import { buildMockModelsConfig } from '@heynixie/models/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { buildStubToolEndpoint } from '../test-utils/build-stub-tool-endpoint';
import { startTestTasks } from '../test-utils/start-test-tasks';
import type { StepCaptureInput } from '../utils/open-step-capture';
import { startSessionRunner } from './start-session-runner';

interface RunnerConfig {
  readonly models: ReturnType<typeof buildMockModelsConfig>;
  readonly credential: FileCredentialRef;
}

async function setupTest() {
  const tasks = await startTestTasks();

  const sandboxes = buildStubSandboxes();

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key' },
  });

  const tools = buildStubToolEndpoint();

  return {
    sandboxes,
    runs: tools.runs,
    steps: tools.steps,
    startRunner: (config: RunnerConfig, capture?: StepCaptureInput[]) =>
      startSessionRunner({
        captureRole: 'task',
        ...(capture === undefined
          ? {}
          : {
              turnInputs: {
                openCapture: (input: StepCaptureInput) => {
                  capture.push(input);

                  return Promise.resolve({
                    baseURL: `${input.profile.baseURL}/~in.test-tag`,
                    close: () => Promise.resolve(),
                  });
                },
              },
            }),
        context: tasks.context,
        profile: {
          profile: resolveRoleProfile(config.models, 'conversation'),
          credential: config.credential,
        },
        store: credentials.store,
        sandboxes: sandboxes.adapter,
        tools: tools.endpoint,
        toolNames: ['memory_write'],
        taskID: 'sweeper',
        image: 'conversation',
        limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
        command: { argv: ['bun', '/opt/nixie/conversation/src/main.ts'], env: {} },
        log: () => {},
      }),
  };
}

test('it sums the token counts over every model turn the session ended', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'tool_use',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 1, cacheWriteTokens: 2 },
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      isError: false,
      turns: 1,
      usage: { inputTokens: 20, outputTokens: 7, cacheReadTokens: 3, cacheWriteTokens: 4 },
    },
  ]);

  const usage = await runner.runSession({
    systemPrompt: 'You write memory.',
    prompt: 'Read the batch.',
    signal: new AbortController().signal,
    stepRunID: 'sweeper:1@1',
  });

  expect(usage).toStrictEqual({
    inputTokens: 30,
    outputTokens: 12,
    cacheReadTokens: 4,
    cacheWriteTokens: 6,
  });
});

test("it gives the session's tools a token for the step that runs it, and stops that token when the session ends", async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
  });

  await runner.runSession({
    systemPrompt: 'You write memory.',
    prompt: 'Read the batch.',
    signal: new AbortController().signal,
    stepRunID: 'sweeper:3@2',
  });

  expect(ctx.steps).toStrictEqual([
    { stepRunID: 'sweeper:3@2', session: null, token: 'step-token-1', isStopped: true },
  ]);

  expect(ctx.sandboxes.turns[0]?.tools.token).toBe('step-token-1');

  expect(ctx.sandboxes.turns[0]?.limits).toStrictEqual({
    modelCalls: null,
    toolCallWaitMs: 900_000,
  });
});

test('it starts each session fresh with the prompt as its one message', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
  });

  await runner.runSession({
    systemPrompt: 'You write memory.',
    prompt: 'Read the batch.',
    signal: new AbortController().signal,
    stepRunID: 'sweeper:1@1',
  });

  expect(ctx.sandboxes.turns).toMatchObject([
    {
      resume: null,
      systemPrompt: 'You write memory.',
      tools: { url: 'http://127.0.0.1:8901', token: 'step-token-1' },
      input: [{ uuid: expect.toBeString(), text: 'Read the batch.' }],
    },
  ]);
});

test('it keeps 5-minute cache entries on a profile that sets a 1-hour lifetime', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({ profiles: { 'chat-direct': { cacheTTL: '1h' } } }),
    credential: buildMockCredentialRef(),
  });

  await runner.runSession({
    systemPrompt: 'You write memory.',
    prompt: 'Read the batch.',
    signal: new AbortController().signal,
    stepRunID: 'sweeper:1@1',
  });

  expect(ctx.sandboxes.turns.map((turn) => turn.profile)).toStrictEqual([
    expect.objectContaining({ cacheTTL: '5m' }),
  ]);
});

test('it throws when the guest fails the session', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
  });

  ctx.sandboxes.setGuestScript(() => [
    { type: 'failed', reason: 'tools_not_connected', detail: "nixie's tool server is failed" },
  ]);

  expect(
    runner.runSession({
      systemPrompt: 'You write memory.',
      prompt: 'Read the batch.',
      signal: new AbortController().signal,
      stepRunID: 'sweeper:1@1',
    }),
  ).rejects.toThrowWithMessage(
    Error,
    "the sweeper session failed: tools_not_connected: nixie's tool server is failed",
  );
});

test('it throws when a model turn of the session ended at a model API error', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'stop_sequence',
      isError: true,
      terminalReason: 'api_error',
      turns: 1,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  expect(
    runner.runSession({
      systemPrompt: 'You write memory.',
      prompt: 'Read the batch.',
      signal: new AbortController().signal,
      stepRunID: 'sweeper:1@1',
    }),
  ).rejects.toThrowWithMessage(Error, 'the sweeper session ended at a model API error');
});

test('it throws an overflow apart from an API error when the session ends at prompt_too_long', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'overflow',
      stopReason: 'stop_sequence',
      isError: true,
      terminalReason: 'prompt_too_long',
      turns: 1,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  expect(
    runner.runSession({
      systemPrompt: 'You write memory.',
      prompt: 'Read the batch.',
      signal: new AbortController().signal,
      stepRunID: 'sweeper:1@1',
    }),
  ).rejects.toThrowWithMessage(Error, "the sweeper session's context passed its window");
});

test('it throws an overflow apart from an API error when the session ends at blocking_limit', async () => {
  const ctx = await setupTest();

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'overflow',
      stopReason: 'stop_sequence',
      isError: true,
      terminalReason: 'blocking_limit',
      turns: 1,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  expect(
    runner.runSession({
      systemPrompt: 'You write memory.',
      prompt: 'Read the batch.',
      signal: new AbortController().signal,
      stepRunID: 'sweeper:1@1',
    }),
  ).rejects.toThrowWithMessage(Error, "the sweeper session's context passed its window");
});

test('it opens the tool run for the system task on the profile model', async () => {
  const ctx = await setupTest();

  await ctx.startRunner({
    models: buildMockModelsConfig({ profiles: { 'chat-direct': { model: 'claude-test-1' } } }),
    credential: buildMockCredentialRef(),
  });

  expect(ctx.runs).toStrictEqual([
    {
      toolUseMetaKey: 'claudecode/toolUseId',
      keepsSession: true,
      runID: 'sweeper',
      thread: 'sweeper',
      logThread: 'sweeper',
      tools: ['memory_write'],
      model: { model: 'claude-test-1', profile: 'chat-direct' },
    },
  ]);
});

test('it keeps the worker sandbox across restarts while its spec matches', async () => {
  const ctx = await setupTest();

  const models = buildMockModelsConfig();

  await ctx.startRunner({ models, credential: buildMockCredentialRef() });
  await ctx.startRunner({ models, credential: buildMockCredentialRef() });

  expect(ctx.sandboxes.created).toMatchObject([{ kind: 'worker', owner: 'sweeper' }]);
  expect(ctx.sandboxes.destroyed).toStrictEqual([]);
});

test('it replaces the worker sandbox when its spec no longer matches', async () => {
  const ctx = await setupTest();

  const profiles = {
    'chat-direct': { baseURL: 'https://api.anthropic.com' },
    'chat-aggregator': { baseURL: 'https://gateway.example/anthropic' },
  };

  await ctx.startRunner({
    models: buildMockModelsConfig({ profiles }),
    credential: buildMockCredentialRef(),
  });

  await ctx.startRunner({
    models: buildMockModelsConfig({ profiles, roles: { conversation: 'chat-aggregator' } }),
    credential: buildMockCredentialRef(),
  });

  expect(ctx.sandboxes.created.map((spec) => spec.grants[0]?.host)).toStrictEqual([
    'api.anthropic.com',
    'gateway.example',
  ]);

  expect(ctx.sandboxes.destroyed).toHaveLength(1);
});

test('it opens a capture for the sweeper role and gives the turn its base URL', async () => {
  const ctx = await setupTest();

  const opened: StepCaptureInput[] = [];

  const runner = await ctx.startRunner(
    { models: buildMockModelsConfig(), credential: buildMockCredentialRef() },
    opened,
  );

  await runner.runSession({
    systemPrompt: 'You write memory.',
    prompt: 'Read the batch.',
    signal: new AbortController().signal,
    stepRunID: 'sweeper:1@1',
  });

  expect(opened).toStrictEqual([
    expect.objectContaining({
      step: { taskID: 'sweeper', stepRunID: 'sweeper:1@1' },
      role: 'task',
      isRewritten: false,
    }),
  ]);

  expect(ctx.sandboxes.turns[0]?.profile.baseURL).toEndWith('/~in.test-tag');
});

test('it marks the capture of a step on a profile outside Claude as rewritten', async () => {
  const ctx = await setupTest();

  const opened: StepCaptureInput[] = [];

  const runner = await ctx.startRunner(
    {
      models: buildMockModelsConfig({
        profiles: { router: { model: 'glm-test-1', outsideClaude: true } },
      }),
      credential: buildMockCredentialRef(),
    },
    opened,
  );

  await runner.runSession({
    systemPrompt: 'You write memory.',
    prompt: 'Read the batch.',
    signal: new AbortController().signal,
    stepRunID: 'sweeper:1@1',
  });

  expect(opened.map((input) => input.isRewritten)).toStrictEqual([true]);

  expect(ctx.sandboxes.turns[0]?.profile).toStrictEqual(
    expect.objectContaining({ requestRewrite: { providerPin: null } }),
  );
});
